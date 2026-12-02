"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { z } from "zod";
import { authClient, requireAccess, session } from "@/lib/sistema/auth";
import { adminClient } from "@/lib/sistema/admin";
import { acceptablePassword } from "@/lib/sistema/password";
import { codeSchema, loginSchema, profileSchema } from "@/lib/sistema/schema";
import { revalidatePath } from "next/cache";

const attempts = new Map<string, { count: number; until: number }>();
async function allowed() {
  const now = Date.now();
  for (const [key, value] of attempts)
    if (value.until <= now) attempts.delete(key);
  const ip =
    (await headers()).get("x-vercel-forwarded-for")?.split(",")[0] || "local";
  const value = attempts.get(ip) ?? { count: 0, until: now + 60_000 };
  if (attempts.size < 10_000) attempts.set(ip, value);
  return ++value.count <= 10;
}
const error = (path: string) => redirect(path + "?error=1");
export async function login(form: FormData) {
  const values = loginSchema.safeParse(Object.fromEntries(form));
  const client = await authClient();
  if (!client || !values.success || !(await allowed()))
    return error("/sistema/login");
  const result = await client.auth.signInWithPassword(values.data);
  if (result.error) return error("/sistema/login");
  redirect("/sistema");
}
export async function logout() {
  const client = await authClient();
  await client?.auth.signOut({ scope: "local" });
  redirect("/sistema/login");
}
export async function changePassword(form: FormData) {
  const state = await session();
  if (!state) redirect("/sistema/login");
  const password = form.get("password");
  if (
    typeof password !== "string" ||
    password !== form.get("confirmacion") ||
    !(await allowed()) ||
    !(await acceptablePassword(password))
  )
    return error("/sistema/contrasena");
  const result = await state.client.auth.updateUser({ password });
  if (result.error) return error("/sistema/contrasena");
  redirect("/sistema");
}
export async function recover(form: FormData) {
  const email = z.email().max(254).safeParse(form.get("email"));
  const client = await authClient();
  if (email.success && client && (await allowed())) {
    const origin = process.env.SISTEMA_ORIGIN;
    if (origin)
      await client.auth.resetPasswordForEmail(email.data, {
        redirectTo: new URL("/sistema/recuperar", origin).href,
      });
  }
  redirect("/sistema/recuperar?enviado=1");
}
export async function verifyRecovery(form: FormData) {
  const token = z.string().min(10).max(2048).safeParse(form.get("token_hash"));
  const type = z.enum(["recovery", "invite"]).safeParse(form.get("type"));
  const client = await authClient();
  if (!client || !token.success || !type.success || !(await allowed()))
    return error("/sistema/recuperar");
  const result = await client.auth.verifyOtp({
    type: type.data,
    token_hash: token.data,
  });
  if (result.error) return error("/sistema/recuperar");
  redirect("/sistema/contrasena");
}
export async function startTotp() {
  const state = await session();
  if (!state || state.profile.debe_cambiar_password) redirect("/sistema");
  const factors = await state.client.auth.mfa.listFactors();
  if (factors.error || factors.data.totp.length) return { error: true };
  for (const factor of factors.data.all.filter(
    (f) => f.factor_type === "totp" && f.status === "unverified",
  )) {
    await state.client.auth.mfa.unenroll({ factorId: factor.id });
  }
  const result = await state.client.auth.mfa.enroll({
    factorType: "totp",
    issuer: "Sefting",
  });
  if (!result.data) return { error: true };
  const { id, totp } = result.data;
  const svg = totp.qr_code.replace(/^data:image\/svg\+xml(?:;utf-8)?,/i, "");
  const qr = svg.trimStart().startsWith("<svg")
    ? "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64")
    : undefined;
  return { id, secret: totp.secret, qr };
}
export async function verifyTotp(form: FormData) {
  const state = await session();
  if (!state || state.profile.debe_cambiar_password) redirect("/sistema");
  const code = codeSchema.safeParse(form.get("codigo"));
  const id = z.uuid().safeParse(form.get("factor"));
  if (!code.success || !id.success || !(await allowed()))
    return error("/sistema/mfa");
  const result = await state.client.auth.mfa.challengeAndVerify({
    factorId: id.data,
    code: code.data,
  });
  if (result.error) return error("/sistema/mfa");
  redirect("/sistema");
}
function profileData(form: FormData) {
  return profileSchema.safeParse({
    ...Object.fromEntries(form),
    activo: form.get("activo") === "on",
  });
}
export async function editProfile(form: FormData) {
  const state = await requireAccess(true);
  const profile = profileData(form);
  const id = z.uuid().safeParse(form.get("id"));
  if (!profile.success || !id.success || state.user.id === id.data)
    return error("/sistema/seguridad");
  const result = await state.client
    .from("perfiles")
    .update(profile.data)
    .eq("id", id.data)
    .select("id")
    .single();
  if (result.error) return error("/sistema/seguridad");
  revalidatePath("/sistema/seguridad");
}
export async function inviteProfile(form: FormData) {
  const state = await requireAccess(true);
  const admin = adminClient(),
    origin = process.env.SISTEMA_ORIGIN;
  const profile = profileData(form);
  const email = z.email().max(254).safeParse(form.get("email"));
  if (!admin || !origin || !profile.success || !email.success)
    return error("/sistema/seguridad");
  const result = await admin.auth.admin.inviteUserByEmail(email.data, {
    redirectTo: new URL("/sistema/recuperar", origin).href,
  });
  if (result.error || !result.data.user) return error("/sistema/seguridad");
  const id = result.data.user.id;
  const inserted = await state.client
    .from("perfiles")
    .insert({ id, ...profile.data });
  if (inserted.error) {
    await admin.auth.admin.deleteUser(id);
    return error("/sistema/seguridad");
  }
  revalidatePath("/sistema/seguridad");
}

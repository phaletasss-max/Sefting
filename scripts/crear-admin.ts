import { randomBytes } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { z } from "zod";

if (!process.stdout.isTTY)
  throw new Error("Ejecuta el script en una terminal interactiva.");
try {
  process.loadEnvFile(".env.local");
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}
const env = z
  .object({
    NEXT_PUBLIC_SUPABASE_URL: z.url(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
    SEFTING_ADMIN_EMAIL: z.email(),
    SEFTING_ADMIN_NOMBRE: z.string().trim().min(2).max(120),
  })
  .safeParse(process.env);
if (!env.success)
  throw new Error("Faltan variables de configuración del administrador.");
const flags = process.argv.slice(2);
if (flags.some((flag) => !["--rotar", "--confirmar-destino"].includes(flag)))
  throw new Error("Opción no reconocida.");
const {
  NEXT_PUBLIC_SUPABASE_URL: url,
  SUPABASE_SERVICE_ROLE_KEY: key,
  SEFTING_ADMIN_EMAIL: email,
  SEFTING_ADMIN_NOMBRE: nombre,
} = env.data;
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname) &&
  !flags.includes("--confirmar-destino")
)
  throw new Error(
    "Verifica el entorno de destino y usa --confirmar-destino si está autorizado.",
  );
const client = createClient(url, key, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const rotate = flags.includes("--rotar");
let uid: string | undefined;
for (let page = 1; ; page++) {
  const result = await client.auth.admin.listUsers({ page, perPage: 100 });
  if (result.error) throw new Error("No se pudo consultar Supabase Auth.");
  uid = result.data.users.find(
    (user) => user.email?.toLowerCase() === email.toLowerCase(),
  )?.id;
  if (uid || result.data.users.length < 100) break;
}
if (!rotate && uid)
  throw new Error(
    "La cuenta existe. Usa --rotar si deseas cambiar su contraseña.",
  );
if (rotate && !uid) throw new Error("La cuenta no existe.");
const password = randomBytes(24).toString("base64url") + "aA9!";
if (uid) {
  const locked = await client
    .from("perfiles")
    .update({ debe_cambiar_password: true })
    .eq("id", uid)
    .eq("rol", "admin")
    .select("id")
    .single();
  if (locked.error)
    throw new Error("La cuenta no tiene el perfil administrativo esperado.");
  const rotated = await client.auth.admin.updateUserById(uid, { password });
  if (rotated.error)
    throw new Error("No se pudo rotar la contraseña. Reintenta la operación.");
  const confirmed = await client
    .from("perfiles")
    .update({ debe_cambiar_password: true })
    .eq("id", uid)
    .select("id")
    .single();
  if (confirmed.error)
    throw new Error("La cuenta requiere revisión antes de entregar acceso.");
} else {
  const created = await client.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (created.error || !created.data.user)
    throw new Error("No se pudo crear la cuenta.");
  uid = created.data.user.id;
  const profile = await client
    .from("perfiles")
    .insert({ id: uid, nombre, rol: "admin", debe_cambiar_password: true });
  if (profile.error) {
    await client.auth.admin.deleteUser(uid);
    throw new Error("No se pudo crear el perfil.");
  }
}
process.stdout.write("Contraseña temporal (cópiala ahora)\n" + password + "\n");

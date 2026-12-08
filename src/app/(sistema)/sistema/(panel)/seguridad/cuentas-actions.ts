"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { contrasenaTemporal } from "@/lib/sistema/cuentas";
import { profileSchema } from "@/lib/sistema/schema";

/**
 * PT-11.5: cuentas del personal sin correo. Solo un administrador con verificación en dos
 * pasos (requireAccess) llega aquí; la contraseña temporal se muestra una vez y no se guarda.
 */
export type EstadoCuenta = { error: string; ok: string; temporal: string };

const fallo = (error: string): EstadoCuenta => ({
  error,
  ok: "",
  temporal: "",
});
const sinClave =
  "Falta la clave de servicio de Supabase en el servidor (SUPABASE_SERVICE_ROLE_KEY).";

/** Usuario de otra persona: la cuenta propia se administra en «Mi cuenta». */
async function otroUsuario(form: FormData) {
  const state = await requireAccess(true);
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success || id.data === state.user.id) return null;
  const { data } = await state.client
    .from("perfiles")
    .select("id,nombre")
    .eq("id", id.data)
    .maybeSingle();
  return data ? { state, id: id.data, nombre: data.nombre as string } : null;
}

export async function crearUsuario(
  _prev: EstadoCuenta,
  form: FormData,
): Promise<EstadoCuenta> {
  const state = await requireAccess(true);
  const admin = adminClient();
  if (!admin) return fallo(sinClave);
  const perfil = profileSchema.safeParse({
    ...Object.fromEntries(form),
    activo: form.get("activo") === "on",
  });
  const email = z.email().max(254).safeParse(form.get("email"));
  if (!perfil.success || !email.success)
    return fallo("Revisa el correo, el nombre, el rol y el descuento máximo.");
  const temporal = contrasenaTemporal();
  const creado = await admin.auth.admin.createUser({
    email: email.data,
    password: temporal,
    email_confirm: true,
  });
  if (creado.error || !creado.data.user)
    return fallo(
      creado.error?.code === "email_exists" ||
        /already/i.test(creado.error?.message ?? "")
        ? "Ese correo ya tiene una cuenta. Búscala en la lista de usuarios."
        : "No se pudo crear la cuenta en Supabase. Revisa la política de contraseñas del proyecto.",
    );
  const id = creado.data.user.id;
  const perfilNuevo = await state.client
    .from("perfiles")
    .insert({ id, ...perfil.data });
  if (perfilNuevo.error) {
    await admin.auth.admin.deleteUser(id);
    return fallo("No se pudo guardar el perfil; la cuenta no se creó.");
  }
  revalidatePath("/sistema/seguridad");
  return {
    error: "",
    ok: `Cuenta creada para ${email.data}. Entrégale esta contraseña en persona: al entrar deberá cambiarla.`,
    temporal,
  };
}

export async function restablecerContrasena(
  _prev: EstadoCuenta,
  form: FormData,
): Promise<EstadoCuenta> {
  const usuario = await otroUsuario(form);
  if (!usuario) return fallo("Usuario inválido.");
  const admin = adminClient();
  if (!admin) return fallo(sinClave);
  const temporal = contrasenaTemporal();
  const cambio = await admin.auth.admin.updateUserById(usuario.id, {
    password: temporal,
  });
  if (cambio.error) return fallo("No se pudo cambiar la contraseña.");
  // Después del cambio: el disparador de la base quita la marca cuando cambia la contraseña.
  const marca = await usuario.state.client.rpc("registrar_accion_cuenta_erp", {
    p_usuario: usuario.id,
    p_accion: "contrasena_temporal",
  });
  if (marca.error)
    return fallo(
      "La contraseña cambió, pero no se pudo exigir el cambio al entrar. Vuelve a restablecerla.",
    );
  revalidatePath("/sistema/seguridad");
  return {
    error: "",
    ok: `Contraseña temporal para ${usuario.nombre}. Entrégala en persona: al entrar deberá cambiarla.`,
    temporal,
  };
}

export async function quitarDobleFactor(
  _prev: EstadoCuenta,
  form: FormData,
): Promise<EstadoCuenta> {
  const usuario = await otroUsuario(form);
  if (!usuario) return fallo("Usuario inválido.");
  const admin = adminClient();
  if (!admin) return fallo(sinClave);
  const factores = await admin.auth.admin.mfa.listFactors({
    userId: usuario.id,
  });
  if (factores.error) return fallo("No se pudo consultar la verificación.");
  if (!factores.data.factors.length)
    return {
      error: "",
      ok: `${usuario.nombre} no tenía verificación en dos pasos.`,
      temporal: "",
    };
  for (const factor of factores.data.factors) {
    const quitado = await admin.auth.admin.mfa.deleteFactor({
      id: factor.id,
      userId: usuario.id,
    });
    if (quitado.error) return fallo("No se pudo quitar la verificación.");
  }
  await usuario.state.client.rpc("registrar_accion_cuenta_erp", {
    p_usuario: usuario.id,
    p_accion: "doble_factor_quitado",
  });
  revalidatePath("/sistema/seguridad");
  return {
    error: "",
    ok: `Verificación en dos pasos quitada a ${usuario.nombre}. La activará de nuevo desde Mi cuenta (para administradores es obligatoria al entrar).`,
    temporal: "",
  };
}

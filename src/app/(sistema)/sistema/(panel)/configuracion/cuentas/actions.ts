"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { contrasenaTemporal } from "@/lib/sistema/cuentas";
import { codigoInvitacion, huellaInvitacion } from "@/lib/sistema/invitaciones";
import { mensajeBase } from "@/lib/sistema/regimen";
import { profileSchema, roles } from "@/lib/sistema/schema";

/**
 * PT-11.5 y PT-11.7: cuentas del personal sin correo. Solo el administrador principal, con
 * verificación en dos pasos; la contraseña temporal y el enlace se muestran una vez y no se
 * guardan.
 */
export type EstadoCuenta = {
  error: string;
  ok: string;
  temporal: string;
  enlace?: string;
};

const fallo = (error: string): EstadoCuenta => ({
  error,
  ok: "",
  temporal: "",
});
const sinClave =
  "Falta la clave de servicio de Supabase en el servidor (SUPABASE_SERVICE_ROLE_KEY).";

const soloPrincipal = "Solo el administrador principal administra accesos.";

/** Sesión del administrador principal; la base vuelve a comprobarlo en cada función. */
async function principal() {
  const state = await requireAccess(true);
  return state.profile.es_raiz ? state : null;
}

/** Usuario de otra persona: la cuenta propia se administra en «Mi cuenta». */
async function otroUsuario(form: FormData) {
  const state = await principal();
  if (!state) return null;
  const id = z.uuid().safeParse(form.get("id"));
  if (!id.success || id.data === state.user.id) return null;
  const { data } = await state.client
    .from("perfiles")
    .select("id,nombre")
    .eq("id", id.data)
    .maybeSingle();
  return data ? { state, id: id.data, nombre: data.nombre as string } : null;
}

function leerPerfil(form: FormData) {
  return profileSchema.safeParse({
    ...Object.fromEntries(form),
    activo: form.get("activo") === "on",
    exige_2fa: form.get("exige_2fa") === "on",
  });
}
const revisaPerfil =
  "Revisa el nombre, el teléfono, el rol y el descuento máximo.";

const invitacion = z.object({
  nota: z.string().trim().max(120),
  correo: z.union([z.literal(""), z.email().max(254)]),
  rol: z.enum(roles),
  sede_id: z.union([z.literal(""), z.uuid()]),
  max_descuento: z.coerce.number().min(0).max(100),
  horas: z.coerce.number().int(),
});

/** Enlace de un solo uso para que la persona cree su cuenta con el rol elegido aquí. */
export async function crearInvitacion(
  _prev: EstadoCuenta,
  form: FormData,
): Promise<EstadoCuenta> {
  const state = await principal();
  if (!state) return fallo(soloPrincipal);
  const d = invitacion.safeParse(Object.fromEntries(form));
  if (!d.success) return fallo("Revisa el correo, el rol y el descuento.");
  const origen = process.env.SISTEMA_ORIGIN;
  if (!origen)
    return fallo("Falta la dirección del sistema (SISTEMA_ORIGIN) en Vercel.");
  const codigo = codigoInvitacion();
  const { error } = await state.client.rpc("crear_invitacion_cuenta_erp", {
    p_huella: huellaInvitacion(codigo),
    p_rol: d.data.rol,
    p_sede: d.data.sede_id || null,
    p_max_descuento: d.data.max_descuento,
    p_exige_2fa: form.get("exige_2fa") === "on",
    p_correo: d.data.correo,
    p_nota: d.data.nota,
    p_horas: d.data.horas,
  });
  if (error) return fallo(mensajeBase(error, "No se pudo crear el enlace."));
  revalidatePath("/sistema/configuracion/cuentas");
  return {
    error: "",
    ok: "Enlace creado. Cópialo ahora: no se vuelve a mostrar.",
    temporal: "",
    enlace: new URL("/" + codigo, origen).href,
  };
}

export async function revocarInvitacion(
  _prev: EstadoCuenta,
  form: FormData,
): Promise<EstadoCuenta> {
  const state = await principal();
  const id = z.uuid().safeParse(form.get("id"));
  if (!state || !id.success) return fallo(soloPrincipal);
  const { error } = await state.client.rpc("revocar_invitacion_cuenta_erp", {
    p_id: id.data,
  });
  if (error) return fallo(mensajeBase(error, "No se pudo anular el enlace."));
  revalidatePath("/sistema/configuracion/cuentas");
  return { error: "", ok: "Enlace anulado.", temporal: "" };
}

/** Rol, permisos, estado y verificación obligatoria de otra persona. */
export async function guardarCuenta(
  _prev: EstadoCuenta,
  form: FormData,
): Promise<EstadoCuenta> {
  const usuario = await otroUsuario(form);
  if (!usuario) return fallo(soloPrincipal);
  const perfil = leerPerfil(form);
  if (!perfil.success) return fallo(revisaPerfil);
  const { error } = await usuario.state.client
    .from("perfiles")
    .update(perfil.data)
    .eq("id", usuario.id)
    .select("id")
    .single();
  if (error)
    return fallo(mensajeBase(error, "No se pudieron guardar los cambios."));
  revalidatePath("/sistema/configuracion/cuentas");
  return { error: "", ok: "Cambios guardados.", temporal: "" };
}

export async function crearUsuario(
  _prev: EstadoCuenta,
  form: FormData,
): Promise<EstadoCuenta> {
  const state = await principal();
  if (!state) return fallo(soloPrincipal);
  const admin = adminClient();
  if (!admin) return fallo(sinClave);
  const perfil = leerPerfil(form);
  const email = z.email().max(254).safeParse(form.get("email"));
  if (!perfil.success || !email.success)
    return fallo("Revisa el correo. " + revisaPerfil);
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
  revalidatePath("/sistema/configuracion/cuentas");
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
  revalidatePath("/sistema/configuracion/cuentas");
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
  revalidatePath("/sistema/configuracion/cuentas");
  return {
    error: "",
    ok: `Verificación en dos pasos quitada a ${usuario.nombre}. Si su cuenta la exige, la configurará de nuevo al entrar.`,
    temporal: "",
  };
}

"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { authClient, session } from "@/lib/sistema/auth";
import {
  huellaInvitacion,
  leerCodigoInvitacion,
} from "@/lib/sistema/invitaciones";
import { allowed } from "@/lib/sistema/limite";
import { acceptablePassword } from "@/lib/sistema/password";
import { telefonoSchema } from "@/lib/sistema/schema";

/** PT-11.7: registro con un enlace de un solo uso creado por el administrador principal. */
export type EstadoRegistro = {
  error: string;
  valores: Record<string, string>;
};

const datosRegistro = z
  .object({
    codigo: z.string(),
    correo: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email("Revisa el correo.").max(254)),
    nombre: z.string().trim().min(2, "Escribe tu nombre.").max(60),
    apellido: z.string().trim().min(2, "Escribe tu apellido.").max(59),
    telefono: telefonoSchema.catch(() => ""),
    password: z
      .string()
      .min(14, "La contraseña necesita al menos 14 caracteres.")
      .max(256),
    confirmacion: z.string(),
    verificacion: z.enum(["si", "no"]).catch("si"),
  })
  .refine((d) => d.telefono, "Revisa el teléfono: solo números, de 6 a 20.")
  .refine(
    (d) => d.password === d.confirmacion,
    "Las dos contraseñas no coinciden.",
  );

export async function abrirCodigo(form: FormData) {
  const codigo = leerCodigoInvitacion(String(form.get("codigo") ?? ""));
  redirect(
    codigo ? `/sistema/registro/${codigo}` : "/sistema/registro?error=1",
  );
}

export async function crearMiCuenta(
  _prev: EstadoRegistro,
  form: FormData,
): Promise<EstadoRegistro> {
  const valores: Record<string, string> = {};
  for (const k of ["correo", "nombre", "apellido", "telefono", "verificacion"])
    valores[k] = String(form.get(k) ?? "");
  const falla = (error: string): EstadoRegistro => ({ error, valores });

  if (!(await allowed()))
    return falla("Demasiados intentos. Espera un minuto y vuelve a probar.");
  if (await session())
    return falla("Ya hay una sesión abierta. Ciérrala para crear otra cuenta.");
  const r = datosRegistro.safeParse(Object.fromEntries(form));
  if (!r.success) return falla(r.error.issues[0].message);
  const d = r.data;
  const admin = adminClient();
  const client = await authClient();
  if (!admin || !client)
    return falla("El registro no está disponible. Avisa al administrador.");

  const codigo = leerCodigoInvitacion(d.codigo);
  const huella = codigo ? huellaInvitacion(codigo) : "";
  const { data: invitacion, error: consulta } = await admin.rpc(
    "consultar_invitacion_cuenta_servicio",
    { p_huella: huella },
  );
  if (consulta)
    return falla("No se pudo revisar la invitación. Inténtalo de nuevo.");
  if (!invitacion)
    return falla(
      "El enlace ya se usó, venció o fue anulado. Pide uno nuevo al administrador.",
    );
  if (invitacion.correo && invitacion.correo !== d.correo)
    return falla("Este enlace es para otro correo. Usa el que te indicaron.");
  if (!(await acceptablePassword(d.password)))
    return falla(
      "Elige otra contraseña: esa aparece en filtraciones conocidas o no se pudo comprobar.",
    );

  const creado = await admin.auth.admin.createUser({
    email: d.correo,
    password: d.password,
    email_confirm: true,
  });
  if (creado.error || !creado.data.user)
    return falla(
      creado.error?.code === "email_exists" ||
        /already/i.test(creado.error?.message ?? "")
        ? "Ese correo ya tiene una cuenta. Ingresa con ella o pide al administrador una contraseña temporal."
        : "No se pudo crear la cuenta. Prueba con otra contraseña o avisa al administrador.",
    );
  const id = creado.data.user.id;
  // Consume la invitación y crea el perfil en un solo paso; si otra persona se adelantó, falla.
  const uso = await admin.rpc("usar_invitacion_cuenta_servicio", {
    p_huella: huella,
    p_usuario: id,
    p_correo: d.correo,
    p_nombre: d.nombre,
    p_apellido: d.apellido,
    p_telefono: d.telefono,
  });
  if (uso.error) {
    await admin.auth.admin.deleteUser(id);
    return falla(
      uso.error.code === "22023"
        ? `${uso.error.message}.`
        : "No se pudo crear la cuenta. Inténtalo de nuevo.",
    );
  }
  const ingreso = await client.auth.signInWithPassword({
    email: d.correo,
    password: d.password,
  });
  if (ingreso.error) redirect("/sistema/login");
  redirect(
    invitacion.exige_2fa || d.verificacion === "si"
      ? "/sistema/mfa"
      : "/sistema",
  );
}

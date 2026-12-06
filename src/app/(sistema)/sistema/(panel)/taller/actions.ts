"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import {
  actaDesdeFormulario,
  valoresFormulario,
  type EstadoActa,
} from "@/lib/sistema/actas";
import { requireAccess } from "@/lib/sistema/auth";
import { normalizarDocumentoCliente } from "@/lib/sistema/documentos-cliente";
import { subirFirmasFormulario } from "@/lib/sistema/evidencias-subida";
import { datosTecnicos, hayDatosTecnicos } from "@/lib/sistema/vehiculo-ficha";
import { siguienteMantenimiento } from "@/lib/sistema/mantenimiento-propuesta";
import {
  avisoFotosFaltantes,
  fotosDesdeFormulario,
} from "@/lib/sistema/evidencias";

const km = z.coerce.number().int().min(0).max(5_000_000);
const notes = z.string().trim().max(2000);
const vehicle = z
  .object({
    cliente_id: z.union([z.uuid(), z.literal("")]),
    nombre: z.string().trim().max(120).default(""),
    documento: z.string().trim().max(25).default(""),
    telefono: z.string().trim().max(25).default(""),
    placa: z
      .string()
      .trim()
      .toUpperCase()
      .transform((s) => s.replace(/[- ]/g, ""))
      .pipe(z.string().regex(/^[A-Z0-9]{5,10}$/)),
    marca: z.string().trim().min(1).max(80),
    modelo: z.string().trim().min(1).max(80),
    kilometraje: km,
    anio: z.union([z.literal(""), z.coerce.number().int().min(1900).max(2100)]),
    color: z.string().trim().max(40),
    vin: z.string().trim().max(40),
  })
  .refine((data) =>
    Boolean(
      data.cliente_id ||
      data.nombre.length >= 2 ||
      normalizarDocumentoCliente(data.documento),
    ),
  );
const id = z.uuid();
const transition = z.discriminatedUnion("estado", [
  z.object({
    id,
    estado: z.literal("cotizado"),
    descripcion: z.string().trim().min(2).max(1000),
    subtotal: z.string().regex(/^\d{1,9}(?:\.\d{1,2})?$/),
  }),
  z.object({ id, estado: z.literal("aprobado") }),
  z.object({
    id,
    estado: z.literal("en_proceso"),
    operador_id: id,
    instrucciones: z.string().trim().min(2).max(1000),
    garantia_dias: z.coerce.number().int().min(0).max(3650),
  }),
  z.object({ id, estado: z.literal("listo") }),
]);
export async function register(form: FormData) {
  const { client } = await requireAccess();
  const data = vehicle.safeParse(Object.fromEntries(form));
  if (!data.success)
    redirect("/sistema/taller?registro=1&error=datos#registro-vehiculo");
  const tecnicos = datosTecnicos.safeParse(Object.fromEntries(form));
  if (!tecnicos.success)
    redirect("/sistema/taller?registro=1&error=datos#registro-vehiculo");
  const result = await client.rpc("registrar_vehiculo", { p: data.data });
  // PT-27.3: los datos técnicos se guardan en la ficha recién creada.
  if (!result.error && hayDatosTecnicos(tecnicos.data)) {
    const ficha = await client.rpc("actualizar_ficha_vehiculo", {
      p_id: result.data,
      p: {
        ...tecnicos.data,
        anio: String(data.data.anio),
        color: data.data.color,
        vin: data.data.vin,
      },
    });
    if (ficha.error)
      redirect(`/sistema/taller/vehiculo/${result.data}?error=ficha`);
  }
  if (result.error) {
    const errores: Record<string, string> = {
      SF001: "documento-duplicado",
      SF002: "cliente-inactivo",
      SF003: "nombre-requerido",
    };
    const error = errores[result.error.code] ?? "1";
    redirect(`/sistema/taller?registro=1&error=${error}#registro-vehiculo`);
  }
  redirect("/sistema/taller/vehiculo/" + result.data);
}

export async function buscarPropietariosPorDocumento(value: string) {
  const { client, profile } = await requireAccess();
  if (profile.rol !== "admin" && profile.rol !== "vendedor")
    return { estado: "error" } as const;
  const documento =
    typeof value === "string" && value.length <= 25
      ? normalizarDocumentoCliente(value)
      : null;
  if (!documento) return { estado: "invalido" } as const;

  const result = await client
    .from("clientes")
    .select("id,nombre,documento,activo")
    .eq("documento_normalizado", documento)
    .order("nombre")
    .order("id")
    .limit(25);
  if (result.error) return { estado: "error" } as const;
  return { estado: "consultado", propietarios: result.data } as const;
}
/** Mensaje de la base si es de validación o permiso; si no, el genérico. */
function mensajeBase(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

const ingresoActa = z.object({
  vehiculo_id: z.uuid(),
  kilometraje: km,
  observaciones: notes.default(""),
  motivo_ingreso: z.string().trim().min(3).max(500),
  problemas_reportados: z.string().trim().max(2000).default(""),
});
export async function registrarIngreso(
  previo: EstadoActa,
  form: FormData,
): Promise<EstadoActa> {
  const { client } = await requireAccess();
  const valores = valoresFormulario(form);
  const fallo = (error: string) => ({
    error,
    valores,
    intento: previo.intento + 1,
  });
  const base = ingresoActa.safeParse(valores);
  if (!base.success)
    return fallo(
      "Revisa el kilometraje y escribe el motivo de ingreso (3 a 500 caracteres).",
    );
  const acta = actaDesdeFormulario(valores, "ingreso");
  if (!acta.ok) return fallo(acta.error);
  // PT-16.1: las cuatro caras y el tablero se guardan con el acta, en la misma transacción.
  if (valores.foto_pendiente === "si")
    return fallo("Espera a que terminen de subir las fotos.");
  const fotos = fotosDesdeFormulario(valores.fotos, base.data.vehiculo_id);
  if (!fotos.ok) return fallo(fotos.error);
  const faltan = avisoFotosFaltantes(fotos.fotos);
  if (faltan) return fallo(faltan);
  // PT-16.3: firmas dibujadas en pantalla (opcionales; se puede firmar en papel).
  const firmas = await subirFirmasFormulario(
    client,
    base.data.vehiculo_id,
    valores,
  );
  if (!firmas.ok) return fallo(firmas.error);
  const result = await client.rpc("ingresar_visita_evidencia", {
    p: {
      ...base.data,
      ...acta.datos,
      fotos: fotos.fotos,
      firmas: firmas.firmas,
    },
  });
  if (result.error)
    return fallo(mensajeBase(result.error, "No se pudo registrar el ingreso."));
  redirect("/sistema/taller/visita/" + result.data);
}

const salidaActa = z.object({
  id,
  kilometraje: km,
  observaciones: notes.default(""),
});
export async function registrarSalida(
  previo: EstadoActa,
  form: FormData,
): Promise<EstadoActa> {
  const { client } = await requireAccess();
  const valores = valoresFormulario(form);
  const fallo = (error: string) => ({
    error,
    valores,
    intento: previo.intento + 1,
  });
  const base = salidaActa.safeParse(valores);
  if (!base.success) return fallo("Revisa el kilometraje de salida.");
  const acta = actaDesdeFormulario(valores, "salida");
  if (!acta.ok) return fallo(acta.error);
  // PT-16.3/16.4: fotos de salida y firmas en pantalla, opcionales, con el acta de salida.
  if (valores.foto_pendiente === "si")
    return fallo("Espera a que terminen de subir las fotos.");
  const visita = await client
    .from("visitas")
    .select("vehiculo_id")
    .eq("id", base.data.id)
    .maybeSingle();
  if (visita.error || !visita.data)
    return fallo("No se pudo consultar la visita. Actualiza la página.");
  const fotos = fotosDesdeFormulario(valores.fotos, visita.data.vehiculo_id);
  if (!fotos.ok) return fallo(fotos.error);
  const firmas = await subirFirmasFormulario(
    client,
    visita.data.vehiculo_id,
    valores,
  );
  if (!firmas.ok) return fallo(firmas.error);
  // PT-17.1: siguiente mantenimiento, programado en la misma transacción de la entrega.
  const mantenimiento = siguienteMantenimiento.safeParse(valores);
  if (!mantenimiento.success)
    return fallo(
      "Revisa el kilometraje y la fecha del siguiente mantenimiento.",
    );
  const result = await client.rpc("entregar_visita_evidencia", {
    p: {
      ...base.data,
      ...acta.datos,
      fotos: fotos.fotos,
      firmas: firmas.firmas,
      ...(mantenimiento.data ? { mantenimiento: mantenimiento.data } : {}),
    },
  });
  if (result.error)
    return fallo(mensajeBase(result.error, "No se pudo registrar la salida."));
  redirect("/sistema/taller/visita/" + base.data.id);
}
export async function advance(form: FormData) {
  const { client, profile } = await requireAccess();
  const origin =
    profile.rol === "mecanico" ? "/sistema/taller" : "/sistema/taller/visita/";
  const data = transition.safeParse(Object.fromEntries(form));
  if (!data.success) redirect("/sistema/taller?error=1");
  const result = await client.rpc("avanzar_visita", { p: data.data });
  const location = profile.rol === "mecanico" ? origin : origin + data.data.id;
  redirect(location + (result.error ? "?error=1" : ""));
}

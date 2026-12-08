"use server";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  fotosDesdeFormulario,
  rutaFoto,
  type MomentoEvidencia,
} from "@/lib/sistema/evidencias";
import { procesarFoto } from "@/lib/sistema/evidencias-servidor";
import { subirFirmasFormulario } from "@/lib/sistema/evidencias-subida";

export type Subida = { ruta: string; error?: never } | { error: string };

/** Mensaje de la base si es de validación o permiso; si no, el genérico. */
function mensajeBase(error: { code?: string; message: string }, otro: string) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

/**
 * Sube una foto de evidencia al bucket privado. El archivo se valida y se reduce aquí, en el
 * servidor; la ruta se registra después con el acta (la base comprueba que exista, que sea
 * JPG y que la haya subido el mismo usuario).
 */
export async function subirFotoEvidencia(form: FormData): Promise<Subida> {
  const { client, profile } = await requireAccess();
  // El mecánico sube fotos de avance (PT-30.2); Storage solo lo deja con vehículos de sus órdenes.
  if (!["admin", "vendedor", "mecanico"].includes(profile.rol))
    return { error: "No tienes permiso para registrar fotos." };
  const vehiculo = z.uuid().safeParse(form.get("vehiculo"));
  const archivo = form.get("foto");
  if (!vehiculo.success || !(archivo instanceof File))
    return { error: "Selecciona una foto." };
  const foto = await procesarFoto(
    new Uint8Array(await archivo.arrayBuffer()),
    archivo.type,
  );
  if (!foto.ok) return { error: foto.error };
  const ruta = rutaFoto(vehiculo.data, randomUUID());
  const { error } = await client.storage
    .from("evidencias")
    .upload(ruta, foto.datos, { contentType: "image/jpeg", upsert: false });
  if (error)
    return { error: "No se pudo guardar la foto. Inténtalo otra vez." };
  return { ruta };
}

export type EstadoFotos = { error: string; ok: boolean; intento: number };

const fotosVisita = z.object({
  visita: z.uuid(),
  vehiculo: z.uuid(),
  momento: z.enum(["ingreso", "avance", "salida"]),
});

/** Registra fotos tomadas después del acta: ingreso pendiente, avance o salida. */
export async function registrarFotosVisita(
  previo: EstadoFotos,
  form: FormData,
): Promise<EstadoFotos> {
  const { client } = await requireAccess();
  const fallo = (error: string) => ({
    error,
    ok: false,
    intento: previo.intento + 1,
  });
  const base = fotosVisita.safeParse(Object.fromEntries(form));
  if (!base.success) return fallo("Vuelve a abrir la visita.");
  if (form.get("foto_pendiente") === "si")
    return fallo("Espera a que terminen de subir las fotos.");
  const fotos = fotosDesdeFormulario(
    String(form.get("fotos") ?? ""),
    base.data.vehiculo,
  );
  if (!fotos.ok) return fallo(fotos.error);
  if (!fotos.fotos.length) return fallo("Toma al menos una foto.");
  const r = await client.rpc("registrar_fotos_visita", {
    p_visita: base.data.visita,
    p_momento: base.data.momento satisfies MomentoEvidencia,
    p_fotos: fotos.fotos,
  });
  if (r.error)
    return fallo(mensajeBase(r.error, "No se pudieron registrar las fotos."));
  revalidatePath("/sistema/taller/visita/" + base.data.visita);
  return { error: "", ok: true, intento: previo.intento + 1 };
}

const anulacion = z.object({
  foto: z.uuid(),
  visita: z.uuid(),
  motivo: z.string().trim().min(5).max(240),
});

/** Anula una foto equivocada (solo administración; nada se borra). */
export async function anularFotoVisita(
  previo: EstadoFotos,
  form: FormData,
): Promise<EstadoFotos> {
  const { client } = await requireAccess(true);
  const fallo = (error: string) => ({
    error,
    ok: false,
    intento: previo.intento + 1,
  });
  const datos = anulacion.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return fallo("Escribe el motivo de la anulación (5 a 240 caracteres).");
  const r = await client.rpc("anular_foto_visita", {
    p_foto: datos.data.foto,
    p_motivo: datos.data.motivo,
  });
  if (r.error) return fallo(mensajeBase(r.error, "No se pudo anular la foto."));
  revalidatePath("/sistema/taller/visita/" + datos.data.visita);
  return { error: "", ok: true, intento: previo.intento + 1 };
}

const visibilidad = z.object({
  foto: z.uuid(),
  visita: z.uuid(),
  visible: z.enum(["si", "no"]),
});

/** Marca si el cliente podrá ver la foto en su portal. */
export async function marcarFotoVisible(form: FormData) {
  const { client, profile } = await requireAccess();
  if (profile.rol !== "admin" && profile.rol !== "vendedor") return;
  const datos = visibilidad.safeParse(Object.fromEntries(form));
  if (!datos.success) return;
  await client.rpc("marcar_foto_visible", {
    p_foto: datos.data.foto,
    p_visible: datos.data.visible === "si",
  });
  revalidatePath("/sistema/taller/visita/" + datos.data.visita);
}

const firmaActa = z.object({
  visita: z.uuid(),
  tipo: z.enum(["ingreso", "salida"]),
});

/** Firma en pantalla un acta ya registrada (retiro sin trabajo o firma pendiente). */
export async function firmarActa(
  previo: EstadoFotos,
  form: FormData,
): Promise<EstadoFotos> {
  const { client } = await requireAccess();
  const fallo = (error: string) => ({
    error,
    ok: false,
    intento: previo.intento + 1,
  });
  const base = firmaActa.safeParse(Object.fromEntries(form));
  if (!base.success) return fallo("Vuelve a abrir la visita.");
  const visita = await client
    .from("visitas")
    .select("vehiculo_id")
    .eq("id", base.data.visita)
    .maybeSingle();
  if (visita.error || !visita.data)
    return fallo("No se pudo consultar la visita.");
  const valores = Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
  const firmas = await subirFirmasFormulario(
    client,
    visita.data.vehiculo_id,
    valores,
  );
  if (!firmas.ok) return fallo(firmas.error);
  if (!firmas.firmas.length) return fallo("Dibuja al menos una firma.");
  const r = await client.rpc("registrar_firmas_acta", {
    p_visita: base.data.visita,
    p_tipo: base.data.tipo,
    p_firmas: firmas.firmas,
  });
  if (r.error)
    return fallo(mensajeBase(r.error, "No se pudieron registrar las firmas."));
  revalidatePath("/sistema/taller/visita/" + base.data.visita);
  return { error: "", ok: true, intento: previo.intento + 1 };
}

const anulacionFirma = z.object({
  firma: z.uuid(),
  visita: z.uuid(),
  motivo: z.string().trim().min(5).max(240),
});

/** Anula una firma equivocada (solo administración) para volver a firmar. */
export async function anularFirmaActa(
  previo: EstadoFotos,
  form: FormData,
): Promise<EstadoFotos> {
  const { client } = await requireAccess(true);
  const fallo = (error: string) => ({
    error,
    ok: false,
    intento: previo.intento + 1,
  });
  const datos = anulacionFirma.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return fallo("Escribe el motivo de la anulación (5 a 240 caracteres).");
  const r = await client.rpc("anular_firma_acta", {
    p_firma: datos.data.firma,
    p_motivo: datos.data.motivo,
  });
  if (r.error)
    return fallo(mensajeBase(r.error, "No se pudo anular la firma."));
  revalidatePath("/sistema/taller/visita/" + datos.data.visita);
  return { error: "", ok: true, intento: previo.intento + 1 };
}

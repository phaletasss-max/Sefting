"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import {
  bucketFiscal,
  claseArchivoFiscal,
  maxArchivoFiscal,
  rutaFiscal,
  tipoFiscal,
} from "@/lib/sistema/cpe/archivo-fiscal";
import { xmlCorresponde } from "@/lib/sistema/emision-manual";
import { mensajeBase } from "@/lib/sistema/regimen";
import { esRuc } from "@/lib/sistema/documentos-venta/modelo";

/** Conserva lo escrito para no perderlo si hay un error. */
export type EstadoManual = {
  error: string;
  ok: string;
  valores: Record<string, string>;
};

const texto = z.string().trim();
const numeracion = {
  serie: texto
    .toUpperCase()
    .regex(
      /^(F[A-Z0-9]{3}|E\d{3}|B[A-Z0-9]{3}|EB\d{2})$/,
      "Copia la serie como la muestra SUNAT (E001 en facturas, EB01 en boletas).",
    ),
  numero: z.coerce
    .number({ error: "Escribe el número que dio SUNAT." })
    .int("Escribe el número que dio SUNAT.")
    .min(1, "Escribe el número que dio SUNAT.")
    .max(99_999_999, "El número tiene como máximo 8 dígitos."),
  fecha: z.iso.date("Elige la fecha de emisión."),
};
const venta = z.uuid("Venta inválida.");
const motivo = texto
  .min(3, "Escribe el motivo.")
  .max(200, "El motivo tiene como máximo 200 caracteres.");

const preparacion = z.discriminatedUnion("tipo", [
  z.object({
    venta,
    tipo: z.literal("factura"),
    receptor: texto.min(2, "Escribe la razón social.").max(120),
    documento: texto
      .regex(/^\d{11}$/, "El RUC tiene 11 dígitos.")
      .refine(
        esRuc,
        "Ese RUC no existe: revisa los dígitos, el último no corresponde.",
      ),
    direccion: texto.min(3, "Escribe la dirección fiscal.").max(200),
  }),
  z.object({
    venta,
    tipo: z.literal("boleta"),
    receptor: texto.min(2, "Escribe el nombre del cliente.").max(120),
    documento: texto.regex(
      /^\d{8}$/,
      "El DNI tiene 8 dígitos (00000000 si el cliente no se identifica).",
    ),
    direccion: texto.max(200),
  }),
]);

function leer(form: FormData) {
  const valores: Record<string, string> = {};
  for (const [k, v] of form) if (typeof v === "string") valores[k] = v;
  return valores;
}

async function ejecutar<T extends { venta: string }>(
  esquema: z.ZodType<T>,
  form: FormData,
  funcion: string,
  argumentos: (d: T) => Record<string, unknown>,
  ok: string,
): Promise<EstadoManual> {
  const { client } = await requireAccess(true);
  const valores = leer(form);
  const d = esquema.safeParse(valores);
  if (!d.success) return { error: d.error.issues[0].message, ok: "", valores };
  const { error } = await client.rpc(funcion, argumentos(d.data));
  if (error)
    return {
      error: mensajeBase(error, "No se pudo guardar. Inténtalo de nuevo."),
      ok: "",
      valores,
    };
  revalidatePath(`/sistema/ventas/${d.data.venta}`);
  return { error: "", ok, valores: {} };
}

export async function prepararManual(_prev: EstadoManual, form: FormData) {
  return ejecutar(
    preparacion,
    form,
    "preparar_emision_manual_erp",
    (d) => ({
      p_venta: d.venta,
      p_tipo: d.tipo,
      p_receptor: d.receptor,
      p_documento: d.documento,
      p_direccion: d.direccion,
    }),
    "Listo para emitir. Sigue los pasos para subirlo a SUNAT.",
  );
}

export async function cancelarManual(_prev: EstadoManual, form: FormData) {
  return ejecutar(
    z.object({ venta, motivo }),
    form,
    "cancelar_emision_manual_erp",
    (d) => ({ p_venta: d.venta, p_motivo: d.motivo }),
    "Preparación cancelada.",
  );
}

export async function registrarManual(_prev: EstadoManual, form: FormData) {
  return ejecutar(
    z.object({
      venta,
      ...numeracion,
      confirmacion: z.literal("1", "Confirma que ya lo emitiste en SUNAT."),
    }),
    form,
    "registrar_emision_manual_erp",
    (d) => ({
      p_venta: d.venta,
      p_serie: d.serie,
      p_numero: d.numero,
      p_fecha: d.fecha,
    }),
    "Comprobante registrado. Ya cuenta en Declaración.",
  );
}

/** El comprobante se registró por error, sin emitirlo en SUNAT: la venta vuelve a General. */
export async function deshacerManual(_prev: EstadoManual, form: FormData) {
  return ejecutar(
    z.object({
      venta,
      motivo,
      confirmacion: z.literal("1", "Confirma que no se emitió en SUNAT."),
    }),
    form,
    "deshacer_registro_manual_erp",
    (d) => ({ p_venta: d.venta, p_motivo: d.motivo }),
    "La venta salió de Declaración y sigue en General.",
  );
}

export async function corregirManual(_prev: EstadoManual, form: FormData) {
  return ejecutar(
    z.object({ venta, ...numeracion, motivo }),
    form,
    "corregir_emision_manual_erp",
    (d) => ({
      p_venta: d.venta,
      p_serie: d.serie,
      p_numero: d.numero,
      p_fecha: d.fecha,
      p_motivo: d.motivo,
    }),
    "Datos corregidos. Si subiste el PDF o XML equivocado, súbelo otra vez.",
  );
}

export async function registrarNotaManual(_prev: EstadoManual, form: FormData) {
  return ejecutar(
    z.object({
      venta,
      ...numeracion,
      tipo_nota: z.enum(["01", "02", "06"], "Elige el tipo de nota."),
      motivo,
      confirmacion: z.literal("1", "Confirma que ya la emitiste en SUNAT."),
    }),
    form,
    "registrar_nota_credito_manual_erp",
    (d) => ({
      p_venta: d.venta,
      p_tipo_nota: d.tipo_nota,
      p_motivo: d.motivo,
      p_serie: d.serie,
      p_numero: d.numero,
      p_fecha: d.fecha,
    }),
    "Nota de crédito registrada. Ya puedes devolver el dinero o anular la venta.",
  );
}

/** Guarda la copia oficial (PDF o XML) que la persona descargó de SUNAT. */
export async function subirArchivoManual(
  _prev: EstadoManual,
  form: FormData,
): Promise<EstadoManual> {
  const { client } = await requireAccess(true);
  const falla = (error: string) => ({ error, ok: "", valores: {} });
  const d = z
    .object({ venta, tipo: tipoFiscal })
    .safeParse({ venta: form.get("venta"), tipo: form.get("tipo") });
  const archivo = form.get("archivo");
  if (!d.success || !(archivo instanceof File) || archivo.size === 0)
    return falla("Elige el PDF o el XML que descargaste de SUNAT.");
  if (archivo.size > maxArchivoFiscal)
    return falla("El archivo supera los 8 MB.");
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  const formato = claseArchivoFiscal(bytes, "pdf")
    ? "pdf"
    : claseArchivoFiscal(bytes, "xml")
      ? "xml"
      : null;
  if (!formato)
    return falla(
      "El archivo no es un PDF ni un XML de SUNAT. Si descargaste un ZIP, descomprímelo y sube el XML.",
    );
  const { data } = await client
    .from(d.data.tipo === "cpe" ? "cpe_ventas_erp" : "notas_credito_erp")
    .select("id,serie,numero,proveedor")
    .eq("venta_id", d.data.venta)
    .maybeSingle();
  if (!data || data.proveedor !== "manual")
    return falla("Registra primero el comprobante emitido en SUNAT.");
  if (formato === "xml" && !xmlCorresponde(bytes, data.serie, data.numero))
    return falla(
      `El XML no corresponde a ${data.serie}-${data.numero}. Revisa el archivo o corrige los datos registrados.`,
    );
  const servicio = adminClient();
  if (!servicio)
    return falla("Falta configurar el almacenamiento del servidor.");
  const { error } = await servicio.storage
    .from(bucketFiscal)
    .upload(rutaFiscal(d.data.tipo, data.id, formato), bytes, {
      contentType: "application/octet-stream",
      upsert: true,
    });
  if (error) return falla("No se pudo guardar el archivo. Inténtalo de nuevo.");
  revalidatePath(`/sistema/ventas/${d.data.venta}`);
  return {
    error: "",
    ok: `${formato.toUpperCase()} de ${data.serie}-${data.numero} guardado.`,
    valores: {},
  };
}

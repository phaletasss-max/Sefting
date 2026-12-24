/**
 * Documentos que se envían por correo y su bandeja (PT-34.2 y 34.3), sin dependencias de Next.
 * La base decide quién puede enviar, a qué correo y cuántas veces.
 */
import { z } from "zod";
import {
  nombrePeriodoEnvio,
  reportesProgramables,
} from "./reportes-programados.ts";

export const clasesDocumento = [
  "estado_cuenta",
  "acta_ingreso",
  "acta_salida",
  "orden_compra",
] as const;
export type ClaseDocumento = (typeof clasesDocumento)[number];

export const nombresClase: Record<string, string> = {
  cotizacion: "Cotización",
  comprobante: "Boleta o factura",
  estado_cuenta: "Estado de cuenta",
  acta_ingreso: "Acta de ingreso",
  acta_salida: "Acta de salida",
  orden_compra: "Orden de compra",
  reporte: "Reporte automático",
};

export const estadosEnvioCorreo: Record<string, string> = {
  reservado: "En curso",
  aceptado: "Enviado",
  confirmado: "Enviado (revisado)",
  incierto: "Por revisar",
  no_enviado: "No salió",
};

const envio = z.object({
  estado: z.string(),
  registrada: z.string(),
  destinatario: z.string().nullable(),
});
export const estadoDocumentoCorreo = z.object({
  correo: z.string().nullable(),
  impedimento: z.string().nullable(),
  envios: z.array(envio),
});

const filaCorreo = envio.extend({
  id: z.uuid(),
  clase: z.string(),
  referencia: z.uuid(),
  documento: z.string().nullable(),
  pedido_por: z.string().nullable(),
});
export type FilaCorreo = z.infer<typeof filaCorreo>;
export const bandejaCorreos = z.object({
  total: z.coerce.number(),
  filas: z.array(filaCorreo),
});

/** Pantalla donde está el documento enviado. */
export function rutaDocumento(f: Pick<FilaCorreo, "clase" | "referencia">) {
  switch (f.clase) {
    case "cotizacion":
      return `/sistema/cotizaciones/${f.referencia}`;
    case "comprobante":
      return `/sistema/ventas/${f.referencia}`;
    case "estado_cuenta":
      return `/sistema/clientes/${f.referencia}/estado-cuenta`;
    case "orden_compra":
      return `/sistema/compras/${f.referencia}`;
    case "acta_ingreso":
    case "acta_salida":
      return `/sistema/taller/visita/${f.referencia}`;
    default:
      return "/sistema/reportes/programados";
  }
}

/** Los reportes llegan como «reporte:periodo»; lo demás ya viene listo para leer. */
export function nombreDocumento(f: Pick<FilaCorreo, "clase" | "documento">) {
  if (f.clase !== "reporte" || !f.documento) return f.documento ?? "";
  const [reporte, periodo] = f.documento.split(":");
  const titulo = Object.hasOwn(reportesProgramables, reporte)
    ? reportesProgramables[reporte as keyof typeof reportesProgramables].titulo
    : reporte;
  return `${titulo} · ${nombrePeriodoEnvio(periodo)}`;
}

/** Desde hace 30 días si no se elige otra fecha. */
export function rangoBandeja(f: { desde: string; hasta: string }, hoy: string) {
  const hasta = f.hasta || (f.desde > hoy ? f.desde : hoy);
  if (f.desde) return { desde: f.desde, hasta };
  const d = new Date(hasta + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 30);
  return { desde: d.toISOString().slice(0, 10), hasta };
}

import { z } from "zod";
import type {
  DocumentoCotizacion,
  EmpresaCotizacion,
} from "./cotizacion-pdf.ts";
import { estadosCotizacion, fechaVigenciaCotizacion } from "./cotizaciones.ts";
const decimal = z
  .union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)])
  .transform(Number)
  .pipe(z.number().finite().nonnegative());
const dinero = decimal.refine(
  (n) => n <= 9999999999.99 && Math.abs(n * 100 - Math.round(n * 100)) < 0.001,
);
const fecha = z.string().refine((v) => Number.isFinite(Date.parse(v)));
const linea = z.object({
  descripcion: z.string().min(1).max(2000),
  cantidad: decimal.refine((n) => n > 0),
  unidad: z.string().min(1),
  precio_unitario: dinero,
  descuento: dinero,
  afectacion: z.enum(["gravado", "exonerado"]),
  subtotal: dinero,
  igv: dinero,
  total: dinero,
});
export const cotizacionDocumento = z.object({
  id: z.uuid(),
  codigo: z.string().regex(/^COT-\d+$/),
  version: z.number().int().positive(),
  origen: z.enum(["taller", "mostrador"]),
  creada: fecha,
  vence: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  estado: z.enum([
    "borrador",
    "enviada",
    "aprobada",
    "rechazada",
    "vencida",
    "convertida",
  ]),
  condiciones: z.string(),
  garantia: z.string(),
  subtotal: dinero,
  igv: dinero,
  total: dinero,
  presupuesto_global: z.boolean(),
  motivo_rechazo: z.string().nullable(),
  cliente: z.string().min(1),
  placa: z.string().nullable(),
  lineas: z.array(linea).min(1).max(100),
  reemplazada_por: z.uuid().nullable(),
  aprobada_nombre: z.string().nullable(),
  aprobada_en: fecha.nullable(),
});
/** Referencia impresa de una cotización: la misma en su PDF y en las actas. */
export const referenciaCotizacion = (c: { codigo: string; version: number }) =>
  c.codigo + " / versión " + c.version;
const cent = (n: number) => Math.round(n * 100);
const fechaLima = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Lima",
});
export function prepararCotizacionDocumento(
  raw: unknown,
  empresa: EmpresaCotizacion,
  extras: {
    documento?: string | null;
    telefono?: string | null;
    vehiculo?: string;
    cuentas?: string | null;
    hoy: string;
  },
): DocumentoCotizacion | null {
  const r = cotizacionDocumento.safeParse(raw);
  if (!r.success) return null;
  const c = r.data;
  for (const l of c.lineas)
    if (cent(l.subtotal) + cent(l.igv) !== cent(l.total)) return null;
  for (const clave of ["subtotal", "igv", "total"] as const)
    if (c.lineas.reduce((s, l) => s + cent(l[clave]), 0) !== cent(c[clave]))
      return null;
  if (cent(c.subtotal) + cent(c.igv) !== cent(c.total)) return null;
  const vencida =
    c.estado === "enviada" && c.vence < extras.hoy && !c.presupuesto_global;
  const estado = estadosCotizacion[vencida ? "vencida" : c.estado];
  return {
    empresa,
    referencia: referenciaCotizacion(c),
    fecha: fechaLima.format(new Date(c.creada)),
    cliente: c.cliente,
    documento: extras.documento,
    telefono: extras.telefono,
    vehiculo: extras.vehiculo ?? c.placa ?? undefined,
    vigencia: c.presupuesto_global
      ? "Sin vigencia comercial registrada"
      : fechaVigenciaCotizacion.format(new Date(c.vence + "T00:00:00Z")),
    estado:
      estado.toUpperCase() +
      (c.reemplazada_por ? " · VERSIÓN REEMPLAZADA" : "") +
      (c.presupuesto_global ? " · PRESUPUESTO GLOBAL HISTÓRICO" : ""),
    condiciones: [
      c.condiciones,
      c.motivo_rechazo ? "Motivo del rechazo: " + c.motivo_rechazo : "",
      c.presupuesto_global
        ? "Presupuesto global histórico, sin desglose original de repuestos."
        : "",
    ]
      .filter(Boolean)
      .join("\n"),
    garantia: c.garantia,
    cuentas: extras.cuentas ?? undefined,
    aceptacion:
      c.aprobada_en && c.aprobada_nombre
        ? "Aprobación registrada: " +
          c.aprobada_nombre +
          " · " +
          fechaLima.format(new Date(c.aprobada_en))
        : undefined,
    precioConIgv: true,
    firmaAceptacion:
      !c.presupuesto_global &&
      !c.reemplazada_por &&
      c.estado === "enviada" &&
      !vencida,
    lineas: c.lineas.map((l) => ({
      descripcion: l.descripcion,
      cantidad: String(l.cantidad),
      unidad: l.unidad,
      precio: l.precio_unitario,
      descuento: l.descuento,
      total: l.total,
      afectacion: l.afectacion === "gravado" ? "Gravado" : "Exonerado",
    })),
    subtotal: c.subtotal,
    igv: c.igv,
    total: c.total,
    descuento: c.lineas.reduce((s, l) => s + cent(l.descuento), 0) / 100,
  };
}

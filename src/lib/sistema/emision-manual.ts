import { z } from "zod";

/**
 * PT-14.5: emisión manual en el portal de SUNAT. El ERP prepara la boleta o factura, la
 * persona la emite con su Clave SOL y registra aquí la serie, el número y la fecha.
 */
export const modosEmision = {
  manual: "Manual en SUNAT",
  proveedor: "Proveedor autorizado (API)",
} as const;
export type ModoEmision = keyof typeof modosEmision;

type Rpc = {
  rpc: (
    fn: "modo_emision_cpe_erp",
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};
const estadoModo = z.object({
  modo: z.enum(["manual", "proveedor"]),
  pendientes: z.coerce.number(),
});

/** Modo vigente, o null si la migración aún no está aplicada (solo existe el proveedor). */
export async function leerModoEmision(client: Rpc) {
  const { data, error } = await client.rpc("modo_emision_cpe_erp");
  const r = estadoModo.safeParse(data);
  return !error && r.success ? r.data : null;
}

export const emisionManual = z.object({
  tipo: z.enum(["boleta", "factura"]),
  receptor: z.string(),
  documento: z.string(),
  direccion: z.string(),
  creada: z.string(),
});
export type EmisionManual = z.infer<typeof emisionManual>;

const n = z.coerce.number();
export const situaciones = {
  emitido: "Emitido en SUNAT",
  en_tramite: "En trámite",
  por_emitir: "Por emitir en SUNAT",
  interno: "Sin comprobante",
  anulado: "Con nota de crédito",
} as const;
export type Situacion = keyof typeof situaciones;

/** Respuesta de `declaracion_mensual_erp(periodo)`. */
export const datosDeclaracion = z.object({
  periodo: z.string(),
  regimen: z.enum(["NRUS", "RER", "RMT", "GENERAL"]).nullable(),
  tasa_renta: n.nullable(),
  general: z.object({
    cantidad: n,
    base: n,
    igv: n,
    total: n,
    sin_emitir: n,
    total_sin_emitir: n,
  }),
  declaracion: z.object({
    boletas: n,
    facturas: n,
    notas: n,
    base: n,
    igv: n,
    total: n,
    igv_compras: n,
    compras_sin_comprobante: n,
    igv_resultado: n.nullable(),
    renta: n.nullable(),
  }),
  filas: z.array(
    z.object({
      id: z.string(),
      numero: n,
      fecha: z.string(),
      cliente: z.string(),
      documento: z.string().nullable(),
      base: n,
      igv: n,
      total: n,
      situacion: z.enum(
        Object.keys(situaciones) as [Situacion, ...Situacion[]],
      ),
      comprobante: z.string().nullable(),
    }),
  ),
});
export type DatosDeclaracion = z.infer<typeof datosDeclaracion>;

/** Comprueba que el XML descargado de SUNAT sea el del comprobante registrado. */
export function xmlCorresponde(
  bytes: Uint8Array,
  serie: string,
  numero: number,
) {
  const ids = new TextDecoder()
    .decode(bytes)
    .matchAll(/<(?:\w+:)?ID(?:\s[^>]*)?>\s*([A-Z0-9]{4})-(\d{1,8})\s*</g);
  return [...ids].some((m) => m[1] === serie && Number(m[2]) === numero);
}

/** Series que se pueden elegir al registrar y el número que sigue en cada una (PT-14.6). */
export const seriesManuales = z
  .array(z.object({ serie: z.string(), siguiente: z.number() }))
  .catch([]);
export type SerieManual = z.infer<typeof seriesManuales>[number];

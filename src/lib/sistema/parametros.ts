/**
 * Series y parámetros del ERP (PT-11.3), sin dependencias de Next para probarlos.
 *
 * - `parametros_erp()` (RPC, cualquier rol) devuelve lo que valida `datosParametros`.
 * - `vigenciaCotizacion(client)` da los días que propone una cotización nueva.
 * - `conSeriesConfiguradas(config, parametros)` reemplaza las series de la emisión
 *   electrónica (variables CPE_SERIE_*) por las guardadas en Configuración, si hay.
 */
import { z } from "zod";
import type { ConfigCpe, EstadoConfigCpe } from "./cpe/config.ts";

export const mediosPago = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  billetera: "Billetera digital (Yape, Plin)",
} as const;
export type MedioPago = keyof typeof mediosPago;
const claveMedio = z.enum(
  Object.keys(mediosPago) as [MedioPago, ...MedioPago[]],
);

const serie = z.string().nullable();
export const datosParametros = z.object({
  vigencia_cotizacion_dias: z.number().int(),
  descuento_maximo_porcentaje: z.coerce.number().nullable(),
  metodo_costeo: z.string().nullable(),
  metodo_costeo_fijado: z.string().nullable(),
  medios_pago: z.array(claveMedio),
  igv_porcentaje: z.number(),
  actualizado: z.string().nullable(),
  series: z
    .object({
      factura: serie,
      boleta: serie,
      nc_factura: serie,
      nc_boleta: serie,
    })
    .nullable(),
  correlativos: z
    .array(
      z.object({
        ambiente: z.enum(["pruebas", "produccion"]),
        serie: z.string(),
        siguiente: z.number(),
        emitidos: z.number(),
      }),
    )
    .nullable(),
});
export type Parametros = z.infer<typeof datosParametros>;

const serieForm = (patron: RegExp, mensaje: string) =>
  z
    .string()
    .transform((s) => s.trim().toUpperCase())
    .refine((s) => s === "" || patron.test(s), mensaje);

/** Formulario de parámetros; la base vuelve a validar todo. */
export const formularioParametros = z
  .object({
    vigencia_cotizacion_dias: z.coerce
      .number({ error: "La vigencia de las cotizaciones va de 1 a 365 días." })
      .int("La vigencia de las cotizaciones va de 1 a 365 días.")
      .min(1, "La vigencia de las cotizaciones va de 1 a 365 días.")
      .max(365, "La vigencia de las cotizaciones va de 1 a 365 días."),
    descuento_maximo_porcentaje: z
      .string()
      .trim()
      .refine(
        (s) =>
          s === "" || (/^\d{1,3}(\.\d{1,2})?$/.test(s) && Number(s) <= 100),
        "El tope de descuento va de 0 a 100 % (déjalo vacío si no hay tope).",
      ),
    medios_pago: z
      .array(claveMedio)
      .min(1, "Elige al menos una forma de pago."),
    serie_factura: serieForm(
      /^F[A-Z0-9]{3}$/,
      "La serie de facturas tiene 4 caracteres y empieza con F (ej. F001).",
    ),
    serie_boleta: serieForm(
      /^B[A-Z0-9]{3}$/,
      "La serie de boletas tiene 4 caracteres y empieza con B (ej. B001).",
    ),
    serie_nc_factura: serieForm(
      /^F[A-Z0-9]{3}$/,
      "La serie de notas de crédito de facturas empieza con F (ej. FC01).",
    ),
    serie_nc_boleta: serieForm(
      /^B[A-Z0-9]{3}$/,
      "La serie de notas de crédito de boletas empieza con B (ej. BC01).",
    ),
  })
  .refine(
    (d) =>
      !(d.serie_factura && d.serie_factura === d.serie_nc_factura) &&
      !(d.serie_boleta && d.serie_boleta === d.serie_nc_boleta),
    "Las notas de crédito necesitan una serie distinta a la del comprobante.",
  );

export const formularioSerie = z.object({
  ambiente: z.enum(["pruebas", "produccion"], {
    error: "Elige el ambiente: pruebas o producción.",
  }),
  serie: z
    .string()
    .transform((s) => s.trim().toUpperCase())
    .refine(
      (s) => /^[BF][A-Z0-9]{3}$/.test(s),
      "La serie tiene 4 caracteres y empieza con F (facturas) o B (boletas).",
    ),
  siguiente: z.coerce
    .number({ error: "El siguiente número va de 1 a 99999999." })
    .int("El siguiente número va de 1 a 99999999.")
    .min(1, "El siguiente número va de 1 a 99999999.")
    .max(99_999_999, "El siguiente número va de 1 a 99999999."),
});

/** Series de Configuración por encima de las variables CPE_SERIE_*. */
export function conSeriesConfiguradas(
  estado: EstadoConfigCpe,
  parametros: Pick<Parametros, "series"> | null,
): EstadoConfigCpe {
  const s = parametros?.series;
  if (!estado.listo || !s) return estado;
  const config: ConfigCpe = {
    ...estado.config,
    series: {
      factura: s.factura ?? estado.config.series.factura,
      boleta: s.boleta ?? estado.config.series.boleta,
    },
    seriesNota: {
      factura: s.nc_factura ?? estado.config.seriesNota.factura,
      boleta: s.nc_boleta ?? estado.config.seriesNota.boleta,
    },
  };
  // Si la mezcla deja una nota con la misma serie que su comprobante, no se usa.
  if (
    config.series.factura === config.seriesNota.factura ||
    config.series.boleta === config.seriesNota.boleta
  )
    return estado;
  return { ...estado, config };
}

type Rpc = {
  rpc: (fn: "parametros_erp") => PromiseLike<{ data: unknown; error: unknown }>;
};

/** Parámetros vigentes, o null si la migración aún no está aplicada. */
export async function leerParametros(client: Rpc) {
  const { data, error } = await client.rpc("parametros_erp");
  const parsed = datosParametros.safeParse(data);
  return !error && parsed.success ? parsed.data : null;
}

/** Días de vigencia que propone una cotización nueva (7 si no hay parámetros). */
export async function vigenciaCotizacion(client: Rpc) {
  return (await leerParametros(client))?.vigencia_cotizacion_dias ?? 7;
}

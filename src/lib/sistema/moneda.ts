import { mediosNuevos, operacionBilletera } from "./adelantos.ts";
/**
 * Dólares (PT-28.3): validación de formularios y formatos. La base calcula conversiones,
 * saldos en dólares y diferencias de cambio (registrar_cobro_moneda).
 */
import { z } from "zod";

export const fuentesTipoCambio = {
  sbs: "SBS",
  sunat: "SUNAT",
  bcrp: "BCRP",
  manual: "Manual",
} as const;

export const usd = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "USD",
});

const decimal = (patron: RegExp, mensaje: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(",", "."))
    .pipe(
      z
        .string()
        .regex(patron, mensaje)
        .refine((v) => Number(v) > 0, mensaje),
    );

const tasa = decimal(
  /^\d{1,2}(\.\d{1,4})?$/,
  "Escribe el tipo de cambio con hasta 4 decimales (por ejemplo 3.7520).",
);

export const formularioTipoCambio = z
  .object({
    fecha: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Elige la fecha del tipo de cambio."),
    compra: tasa,
    venta: tasa,
    fuente: z.enum(["sbs", "sunat", "bcrp", "manual"], {
      error: "Elige la fuente del tipo de cambio.",
    }),
    motivo: z
      .string()
      .trim()
      .max(240, "El motivo admite hasta 240 caracteres."),
  })
  .refine((d) => Number(d.compra) <= Number(d.venta), {
    message: "El tipo de cambio compra no puede ser mayor que el de venta.",
    path: ["compra"],
  });

export const formularioCobroMoneda = z
  .object({
    id: z.uuid("Vuelve a abrir la venta."),
    venta: z.uuid("Vuelve a abrir la venta."),
    moneda: z.enum(["PEN", "USD"], { error: "Elige la moneda del cobro." }),
    importe: decimal(
      /^\d{1,10}(\.\d{1,2})?$/,
      "Escribe el importe con hasta 2 decimales.",
    ),
    medio: z.enum(mediosNuevos, { error: "Elige el medio de cobro." }),
    referencia: z
      .string()
      .trim()
      .max(100, "La referencia admite hasta 100 caracteres."),
  })
  .refine(
    (d) =>
      !["yape", "plin"].includes(d.medio) ||
      operacionBilletera.test(d.referencia),
    {
      message:
        "Escribe el número de operación de Yape o Plin (3 a 40 letras o números).",
      path: ["referencia"],
    },
  );

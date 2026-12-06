/**
 * Adelantos de clientes (PT-28.1): validación del formulario y textos compartidos.
 * La base (registrar_adelanto, aplicar_adelanto, liberar_adelanto) vuelve a validar todo.
 */
import { z } from "zod";

export const rolesAdelanto = ["admin", "caja"];
export const rolesVerAdelantos = ["admin", "vendedor", "caja"];

export const estadosAdelanto = {
  vigente: "Por aplicar",
  aplicado: "Aplicado a la venta",
  saldo_favor: "Saldo a favor",
  devuelto: "Devuelto",
} as const;
export type EstadoAdelanto = keyof typeof estadosAdelanto;

/** Medios para registrar un adelanto o un cobro en dólares (PT-10.4: Yape y Plin separados). */
export const mediosAdelanto = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  yape: "Yape",
  plin: "Plin",
} as const;

/** Nombre de cualquier medio guardado; «billetera» queda en los registros anteriores. */
export const nombresMedioAdelanto: Record<string, string> = {
  ...mediosAdelanto,
  billetera: "Billetera digital (anterior)",
};

export const mediosNuevos = [
  "efectivo",
  "tarjeta",
  "transferencia",
  "yape",
  "plin",
] as const;
export const operacionBilletera = /^[A-Za-z0-9-]{3,40}$/;

const importe = z
  .string()
  .trim()
  .transform((v) => v.replace(",", "."))
  .pipe(
    z
      .string()
      .regex(
        /^\d{1,10}(\.\d{1,2})?$/,
        "Escribe el importe con hasta 2 decimales.",
      )
      .refine((v) => Number(v) > 0, "El importe debe ser mayor que cero."),
  );

/** Documento elegido en el formulario: «cotizacion:<uuid>» u «orden:<uuid>». */
const documento = z
  .string()
  .regex(
    /^(cotizacion|orden):[0-9a-f-]{36}$/i,
    "Elige la cotización aprobada o la orden de trabajo.",
  )
  .transform((v) => {
    const [origen, id] = v.split(":");
    return { origen: origen as "cotizacion" | "orden", id };
  })
  .refine((d) => z.uuid().safeParse(d.id).success, "Documento inválido.");

export const formularioAdelanto = z
  .object({
    id: z.uuid("Vuelve a abrir el formulario."),
    documento,
    importe,
    medio: z.enum(mediosNuevos, { error: "Elige el medio de pago." }),
    referencia: z
      .string()
      .trim()
      .max(100, "La referencia admite hasta 100 caracteres."),
  })
  .refine((d) => d.medio === "efectivo" || d.referencia.length > 0, {
    message: "Escribe el número de operación o voucher.",
    path: ["referencia"],
  })
  .refine(
    (d) =>
      !["yape", "plin"].includes(d.medio) ||
      operacionBilletera.test(d.referencia),
    {
      message:
        "El número de operación de Yape o Plin tiene de 3 a 40 letras o números.",
      path: ["referencia"],
    },
  );

export const formularioLiberacion = z.object({
  adelanto: z.uuid("Vuelve a abrir el adelanto."),
  destino: z.enum(["devolucion", "saldo_favor"], {
    error: "Elige si se devuelve o queda como saldo a favor.",
  }),
  motivo: z
    .string()
    .trim()
    .min(3, "Escribe el motivo (3 a 240 caracteres).")
    .max(240, "Escribe el motivo (3 a 240 caracteres)."),
  referencia: z
    .string()
    .trim()
    .max(100, "La referencia admite hasta 100 caracteres."),
});

/** Primer mensaje de error de Zod, para mostrarlo tal cual. */
export function primerError(error: z.ZodError) {
  return error.issues[0]?.message ?? "Revisa los datos del formulario.";
}

/** Mensaje de la base (validación o acceso) o uno genérico. */
export function mensajeBase(
  error: { code?: string; message: string },
  otro: string,
) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

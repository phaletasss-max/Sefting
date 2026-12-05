import { z } from "zod";
import { regimenesTributarios } from "./regimenes.ts";

export { regimenesTributarios };
export const codigosRegimen = ["NRUS", "RER", "RMT", "GENERAL"] as const;
export type CodigoRegimen = (typeof codigosRegimen)[number];

/** Parámetros tributarios que el ERP sabe usar. Sus valores los carga y confirma el contador. */
export const clavesParametro = {
  uit: "UIT del año",
  tope_ingresos_mes: "Tope de ingresos del mes",
  tope_ingresos_anio: "Tope de ingresos del año",
  tope_compras_mes: "Tope de compras del mes",
  tope_compras_anio: "Tope de compras del año",
} as const;
export type ClaveParametro = keyof typeof clavesParametro;

export const unidadesParametro = {
  soles: "Soles",
  uit: "UIT",
} as const;

const n = z.coerce.number();

export const filaHistorial = z.object({
  id: z.uuid(),
  desde: z.string(),
  regimen: z.enum(codigosRegimen),
  motivo: z.string(),
  registrado: z.string(),
  anulado: z.string().nullable(),
  motivo_anulacion: z.string().nullable(),
});
export type FilaHistorial = z.infer<typeof filaHistorial>;

export const filaParametro = z.object({
  id: z.uuid(),
  anio: n,
  regimen: z.enum(codigosRegimen).nullable(),
  clave: z.enum(
    Object.keys(clavesParametro) as [ClaveParametro, ...ClaveParametro[]],
  ),
  valor: n,
  unidad: z.enum(["soles", "uit"]),
  fuente: z.string(),
  fecha_fuente: z.string(),
  registrado: z.string(),
  confirmado_contador: z.string().nullable(),
  confirmado: z.string().nullable(),
  reemplazado: z.string().nullable(),
  motivo_baja: z.string().nullable(),
});
export type FilaParametro = z.infer<typeof filaParametro>;

/** Periodo mensual AAAA-MM. */
export const periodo = z
  .string()
  .regex(/^(20\d{2}|2100)-(0[1-9]|1[0-2])$/, "Usa el formato AAAA-MM.");

/** Periodo AAAA-MM en curso en Lima. */
export function periodoActualLima(ahora = new Date()) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(ahora);
  const valor = (tipo: string) => partes.find((p) => p.type === tipo)?.value;
  return `${valor("year")}-${valor("month")}`;
}

/** Periodo pedido en la URL o, si no es válido, el periodo en curso. */
export function periodoElegido(texto: string | undefined, actual: string) {
  const p = periodo.safeParse(texto);
  return p.success && p.data <= actual ? p.data : actual;
}

const mesLargo = new Intl.DateTimeFormat("es-PE", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
export const nombrePeriodo = (p: string) =>
  mesLargo.format(new Date(`${p}-01T00:00:00Z`));

/** Nombre del régimen o «Sin definir». */
export const nombreRegimen = (codigo: string | null | undefined) =>
  codigo && codigo in regimenesTributarios
    ? regimenesTributarios[codigo as CodigoRegimen]
    : "Sin definir";

/** Mensaje de un error de la base: los de validación y acceso se muestran tal cual. */
export function mensajeBase(
  error: { code?: string; message: string },
  otro: string,
) {
  return error.code === "22023" || error.code === "42501"
    ? `${error.message}.`
    : otro;
}

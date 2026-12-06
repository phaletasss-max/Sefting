import { z } from "zod";

export const estadosConteo = {
  abierto: "Abierto (en captura)",
  contado: "Contado (por aprobar)",
  aprobado: "Aprobado",
  anulado: "Anulado",
} as const;

export const fechaConteo = (valor: string) =>
  new Intl.DateTimeFormat("es-PE", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Lima",
  }).format(new Date(valor));

const numero = z.union([z.number(), z.string()]).transform(Number);
const opcional = z
  .union([z.number(), z.string(), z.null()])
  .transform((v) => (v === null ? null : Number(v)));

export const diferenciaConteo = z.object({
  producto_id: z.string(),
  nombre: z.string(),
  unidad: z.string().nullable(),
  teorico: numero,
  contado: opcional,
  diferencia: opcional,
  costo_promedio: opcional,
  valor_diferencia: opcional,
});
export type DiferenciaConteo = z.infer<typeof diferenciaConteo>;

/** Resumen de las diferencias: líneas pendientes, con diferencia y valor neto (si se ve el costo). */
export function resumenConteo(filas: DiferenciaConteo[]) {
  const pendientes = filas.filter((f) => f.contado === null).length;
  const conDiferencia = filas.filter(
    (f) => f.diferencia !== null && f.diferencia !== 0,
  ).length;
  const valores = filas
    .map((f) => f.valor_diferencia)
    .filter((v): v is number => v !== null);
  const valor = valores.length
    ? Math.round(valores.reduce((a, b) => a + b, 0) * 100) / 100
    : null;
  return { pendientes, conDiferencia, valor };
}

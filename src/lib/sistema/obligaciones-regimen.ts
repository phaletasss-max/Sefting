import { z } from "zod";

const n = z.coerce.number();

/** Respuesta de `obligaciones_empresa_erp(anio)`. */
export const obligacionesEmpresa = z.object({
  anio: n,
  regimen: z.enum(["NRUS", "RER", "RMT", "GENERAL"]).nullable(),
  ingresos: n,
  uit: n.nullable(),
  falta_uit: z.boolean(),
  pendientes_confirmar: n,
  obligaciones: z.array(
    z.object({
      id: z.uuid(),
      obligacion: z.string(),
      enlace: z.string().nullable(),
      desde: n.nullable(),
      hasta: n.nullable(),
      fuente: z.string(),
      contador: z.string(),
    }),
  ),
});
export type ObligacionesEmpresa = z.infer<typeof obligacionesEmpresa>;

export function leerObligaciones(datos: unknown) {
  const r = obligacionesEmpresa.safeParse(datos);
  return r.success ? r.data : null;
}

/** Fila de `obligaciones_regimen` para la pantalla de administración. */
export const filaObligacion = z.object({
  id: z.uuid(),
  regimen: z.enum(["NRUS", "RER", "RMT", "GENERAL"]),
  desde_ingresos: n,
  hasta_ingresos: n.nullable(),
  unidad: z.enum(["soles", "uit"]),
  obligacion: z.string(),
  enlace_reporte: z.string().nullable(),
  fuente: z.string(),
  confirmado_contador: z.string().nullable(),
  confirmado: z.string().nullable(),
  retirado: z.string().nullable(),
  motivo_retiro: z.string().nullable(),
});
export type FilaObligacion = z.infer<typeof filaObligacion>;

/** Exportaciones del ERP que se pueden enlazar a una obligación. */
export const reportesDisponibles: Record<string, string> = {
  "/sistema/reportes/registros": "Registro de Ventas y de Compras",
  "/sistema/inventario/kardex": "Kardex de existencias",
};

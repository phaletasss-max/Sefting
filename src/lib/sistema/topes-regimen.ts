import { z } from "zod";

const n = z.coerce.number();

/** Respuesta de `topes_regimen_erp(vista)`. */
export const topesRegimen = z.object({
  vista: z.enum(["demo", "ruc"]),
  anio: n,
  mes: z.string(),
  regimen: z.enum(["NRUS", "RER", "RMT", "GENERAL"]).nullable(),
  ingresos_mes: n,
  ingresos_anio: n,
  compras_mes: n,
  compras_anio: n,
  pendientes_confirmar: n,
  topes: z.array(
    z.object({
      clave: z.enum([
        "tope_ingresos_mes",
        "tope_ingresos_anio",
        "tope_compras_mes",
        "tope_compras_anio",
      ]),
      tope: n,
      acumulado: n,
      porcentaje: n,
      falta: n,
      nivel: z.enum(["normal", "aviso", "alerta"]),
    }),
  ),
});
export type TopesRegimen = z.infer<typeof topesRegimen>;

export const nombresTope: Record<
  TopesRegimen["topes"][number]["clave"],
  string
> = {
  tope_ingresos_mes: "Ingresos del mes (sin IGV)",
  tope_ingresos_anio: "Ingresos del año (sin IGV)",
  tope_compras_mes: "Compras del mes",
  tope_compras_anio: "Compras del año",
};

export function leerTopesRegimen(datos: unknown) {
  const r = topesRegimen.safeParse(datos);
  return r.success ? r.data : null;
}

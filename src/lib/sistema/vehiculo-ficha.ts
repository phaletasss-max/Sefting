import { z } from "zod";

export const combustiblesVehiculo = [
  ["gasolina", "Gasolina"],
  ["diesel", "Diésel"],
  ["glp", "GLP"],
  ["gnv", "GNV"],
  ["hibrido", "Híbrido"],
  ["electrico", "Eléctrico"],
] as const;
export const transmisionesVehiculo = [
  ["mecanica", "Mecánica"],
  ["automatica", "Automática"],
  ["cvt", "CVT"],
] as const;
export const etiquetaCombustible = Object.fromEntries(
  combustiblesVehiculo,
) as Record<string, string>;
export const etiquetaTransmision = Object.fromEntries(
  transmisionesVehiculo,
) as Record<string, string>;

const texto = (max: number) => z.string().trim().max(max).default("");
const opcion = (valores: readonly (readonly [string, string])[]) =>
  z.enum(["", ...valores.map(([k]) => k)] as [string, ...string[]]).default("");

/** Datos técnicos que se registran y editan en la ficha (PT-27.3). */
export const datosTecnicos = z.object({
  version: texto(60),
  motor: texto(60),
  combustible: opcion(combustiblesVehiculo),
  transmision: opcion(transmisionesVehiculo),
});
export type DatosTecnicos = z.infer<typeof datosTecnicos>;

/** Ficha editable: datos técnicos más año, color y VIN. */
export const fichaVehiculo = datosTecnicos.extend({
  anio: z.union([
    z.literal(""),
    z.coerce.number().int().min(1900).max(2100).transform(String),
  ]),
  color: texto(40),
  vin: texto(40),
});

export const hayDatosTecnicos = (d: DatosTecnicos) =>
  Object.values(d).some(Boolean);

export const zonasDano = [
  ["parachoques_delantero", "Parachoques delantero", 50, 7],
  ["capo", "Capó", 50, 21],
  ["parabrisas", "Parabrisas", 50, 34],
  ["izquierdo_delantero", "Lateral izquierdo delantero", 22, 38],
  ["derecho_delantero", "Lateral derecho delantero", 78, 38],
  ["techo", "Techo", 50, 50],
  ["izquierdo_trasero", "Lateral izquierdo trasero", 22, 67],
  ["derecho_trasero", "Lateral derecho trasero", 78, 67],
  ["luna_trasera", "Luna trasera", 50, 72],
  ["maletera", "Maletera", 50, 84],
  ["parachoques_trasero", "Parachoques trasero", 50, 94],
] as const;
export const tiposDano = [
  ["choque", "Choque"],
  ["abolladura", "Abolladura"],
  ["rayon", "Rayón"],
  ["pintura", "Pintura levantada"],
  ["hueco", "Hueco o perforación"],
  ["oxido", "Óxido"],
  ["rotura", "Rotura"],
  ["pieza_suelta", "Pieza suelta"],
  ["otro", "Otro"],
] as const;

export type DanoVehiculo = {
  zona: (typeof zonasDano)[number][0];
  tipo: (typeof tiposDano)[number][0];
  observacion: string;
};
export const maxDanos = 30;
export function validarDanos(valor: unknown): DanoVehiculo[] {
  if (!Array.isArray(valor) || valor.length > maxDanos)
    throw new Error("Registra hasta 30 daños por acta.");
  return valor.map((d: unknown) => {
    if (!d || typeof d !== "object" || Array.isArray(d))
      throw new Error("Daño inválido.");
    const r = d as Record<string, unknown>;
    const zona = zonasDano.find(([k]) => k === r.zona);
    const tipo = tiposDano.find(([k]) => k === r.tipo);
    const observacion =
      typeof r.observacion === "string" ? r.observacion.trim() : "";
    if (!zona || !tipo || !observacion || [...observacion].length > 300)
      throw new Error("Revisa la zona, tipo y observación del daño.");
    return { zona: zona[0], tipo: tipo[0], observacion };
  });
}
export function describirDano(d: DanoVehiculo) {
  return [
    zonasDano.find(([k]) => k === d.zona)?.[1],
    tiposDano.find(([k]) => k === d.tipo)?.[1],
    d.observacion,
  ].join(" · ");
}

/** Vistas laterales: la parte delantera se mantiene a la izquierda en ambos dibujos. */
export const vistasLaterales = [
  {
    nombre: "Lateral izquierdo",
    zonas: ["izquierdo_delantero", "izquierdo_trasero"],
  },
  {
    nombre: "Lateral derecho",
    zonas: ["derecho_delantero", "derecho_trasero"],
  },
] as const;
export const perfilVehiculo = [
  [5, 68],
  [8, 49],
  [25, 42],
  [37, 19],
  [66, 19],
  [79, 42],
  [92, 48],
  [96, 68],
  [91, 76],
  [8, 76],
  [5, 68],
] as const;
export const marcasLaterales = [
  [34, 60],
  [67, 60],
] as const;

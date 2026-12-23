/** Flujo de caja proyectado (PT-37.5): solo con lo que ya está registrado, sin estimar ventas. */
export type Movimiento = {
  tipo: "cobro" | "pago";
  documento: string;
  tercero: string;
  /** Fecha esperada, AAAA-MM-DD. */
  fecha: string;
  importe: number;
  ruta: string;
};
export const tramosFlujo = [
  "Próximos 30 días",
  "De 31 a 60 días",
  "De 61 a 90 días",
  "Después de 90 días",
] as const;

const centimos = (v: number) => Math.round(v * 100);
export const sumarDias = (fecha: string, dias: number) => {
  const d = new Date(fecha + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
};
export const diasEntre = (desde: string, hasta: string) =>
  Math.round(
    (Date.parse(hasta + "T00:00:00Z") - Date.parse(desde + "T00:00:00Z")) /
      86400000,
  );

/** Tramo del movimiento; null si ya venció. */
export const tramoFlujo = (fecha: string, hoy: string) => {
  const dias = diasEntre(hoy, fecha);
  return dias < 0 ? null : dias <= 30 ? 0 : dias <= 60 ? 1 : dias <= 90 ? 2 : 3;
};

/**
 * Los pagos vencidos se descuentan ya, porque se deben. Los cobros atrasados se muestran
 * aparte y no se suman: no se sabe cuándo entrarán.
 */
export function proyectarFlujo(
  disponible: number,
  movimientos: Movimiento[],
  hoy: string,
) {
  const cobros = [0, 0, 0, 0],
    pagos = [0, 0, 0, 0];
  let cobrosAtrasados = 0,
    pagosVencidos = 0;
  for (const m of movimientos) {
    const t = tramoFlujo(m.fecha, hoy),
      v = centimos(m.importe);
    if (m.tipo === "cobro") {
      if (t === null) cobrosAtrasados += v;
      else cobros[t] += v;
    } else if (t === null) pagosVencidos += v;
    else pagos[t] += v;
  }
  let saldo = centimos(disponible) - pagosVencidos;
  const inicial = saldo;
  const tramos = tramosFlujo.map((titulo, i) => {
    saldo += cobros[i] - pagos[i];
    return {
      titulo,
      cobros: cobros[i] / 100,
      pagos: pagos[i] / 100,
      saldo: saldo / 100,
    };
  });
  return {
    disponible: centimos(disponible) / 100,
    pagosVencidos: pagosVencidos / 100,
    cobrosAtrasados: cobrosAtrasados / 100,
    inicial: inicial / 100,
    tramos,
  };
}

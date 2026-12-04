import {
  importeCentimos,
  validarCobroPrueba,
  type MedioCaja,
} from "./caja-control.ts";
export type Adelanto = {
  id: number;
  importe: number;
  medio: MedioCaja;
  operacion: string;
  fecha: string;
  estado: "disponible" | "aplicado" | "devuelto" | "favor";
};
export type LibroAdelantos = {
  total: number;
  estado: "aprobada" | "venta" | "anulada";
  adelantos: Adelanto[];
};
export const libroAdelantosInicial = (): LibroAdelantos => ({
  total: 30000,
  estado: "aprobada",
  adelantos: [],
});
export function resumenAdelantos(l: LibroAdelantos) {
  const suma = (e: Adelanto["estado"]) =>
    l.adelantos
      .filter((a) => a.estado === e)
      .reduce((s, a) => s + a.importe, 0);
  const disponible = suma("disponible"),
    aplicado = suma("aplicado"),
    devuelto = suma("devuelto"),
    favor = suma("favor");
  const recibido = l.adelantos.reduce((s, a) => s + a.importe, 0);
  return {
    recibido,
    disponible,
    aplicado,
    devuelto,
    favor,
    neto: recibido - devuelto,
    saldo: l.estado === "venta" ? l.total - aplicado : null,
    pendienteEstimado: l.estado === "aprobada" ? l.total - disponible : null,
  };
}
export type ResultadoAdelanto =
  { ok: true; libro: LibroAdelantos } | { ok: false; error: string };
const error = (error: string): ResultadoAdelanto => ({ ok: false, error });
export function nuevoAdelanto(
  l: LibroAdelantos,
  d: { importe: string; medio: MedioCaja; operacion: string; fecha: string },
): ResultadoAdelanto {
  if (l.estado !== "aprobada")
    return error("Solo una cotización aprobada sin venta admite adelantos.");
  if (l.adelantos.length >= 100)
    return error("Máximo 100 adelantos de prueba.");
  const validacion = validarCobroPrueba(d),
    importe = importeCentimos(d.importe),
    op = d.operacion.trim();
  if (validacion || importe === null)
    return error(validacion || "Importe inválido.");
  if (op.length > 60) return error("Referencia demasiado larga.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) return error("Fecha inválida.");
  const fecha = new Date(d.fecha + "T00:00:00Z");
  if (
    !Number.isFinite(fecha.getTime()) ||
    fecha.toISOString().slice(0, 10) !== d.fecha
  )
    return error("Fecha inválida.");
  if (
    op &&
    l.adelantos.some(
      (a) =>
        a.medio === d.medio && a.operacion.toLowerCase() === op.toLowerCase(),
    )
  )
    return error("Operación de prueba duplicada.");
  if (importe > (resumenAdelantos(l).pendienteEstimado ?? 0))
    return error("El adelanto supera el importe pendiente.");
  return {
    ok: true,
    libro: {
      ...l,
      adelantos: [
        ...l.adelantos,
        {
          id: l.adelantos.length + 1,
          importe,
          medio: d.medio,
          operacion: op,
          fecha: d.fecha,
          estado: "disponible",
        },
      ],
    },
  };
}
export function cambiarAdelantos(
  l: LibroAdelantos,
  accion: "venta" | "anular" | "devolver" | "favor",
  id?: number,
): ResultadoAdelanto {
  if (accion === "venta") {
    if (l.estado !== "aprobada")
      return error("La cotización ya tiene venta o está anulada.");
    return {
      ok: true,
      libro: {
        ...l,
        estado: "venta",
        adelantos: l.adelantos.map((a) =>
          a.estado === "disponible" ? { ...a, estado: "aplicado" } : a,
        ),
      },
    };
  }
  if (accion === "anular") {
    if (l.estado !== "aprobada")
      return error("Esta simulación no anula una venta registrada.");
    return { ok: true, libro: { ...l, estado: "anulada" } };
  }
  if (l.estado !== "anulada")
    return error("Solo se resuelve un adelanto de cotización anulada.");
  const a = l.adelantos.find((a) => a.id === id);
  if (!a || a.estado !== "disponible")
    return error("El adelanto ya fue resuelto o no existe.");
  return {
    ok: true,
    libro: {
      ...l,
      adelantos: l.adelantos.map((a) =>
        a.id === id
          ? { ...a, estado: accion === "devolver" ? "devuelto" : "favor" }
          : a,
      ),
    },
  };
}

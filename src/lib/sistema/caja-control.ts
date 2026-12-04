export function filtrosCaja(q: Record<string, string | string[] | undefined>) {
  const leer = (k: string) =>
    typeof q[k] === "string" ? (q[k] as string) : "";
  const fecha = (k: string) => {
    const v = leer(k);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "";
    const d = new Date(v + "T00:00:00Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v
      ? v
      : "";
  };
  const desde = fecha("desde"),
    hasta = fecha("hasta"),
    fin = hasta ? new Date(hasta + "T00:00:00Z") : null;
  if (fin) fin.setUTCDate(fin.getUTCDate() + 1);
  const p = Number(leer("pagina")),
    e = leer("estado"),
    d = leer("diferencia"),
    c = leer("columnas");
  return {
    buscar: leer("buscar")
      .trim()
      .slice(0, 80)
      .replace(/[%_\\]/g, " ")
      .trim(),
    desde,
    hasta,
    hastaExclusiva: fin?.toISOString().slice(0, 10) ?? "",
    rangoInvalido: !!(desde && hasta && desde > hasta),
    estado: e === "abierto" || e === "cerrado" ? e : "",
    diferencia: ["faltante", "sobrante", "cuadrado"].includes(d) ? d : "",
    columnas: c === "compacta" ? "compacta" : "todas",
    orden: leer("orden") === "asc" ? "asc" : "desc",
    pagina: Number.isSafeInteger(p) && p >= 1 && p <= 100000 ? p : 1,
  };
}
const diaLima = (fecha: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(fecha));
export function evaluarReapertura(
  rol: string,
  cerrada: string | null,
  ahora: string,
  otroAbierto: boolean,
  motivo: string,
) {
  if (rol !== "admin")
    return "Solo administración puede autorizar la reapertura.";
  if (
    !cerrada ||
    !Number.isFinite(Date.parse(cerrada)) ||
    !Number.isFinite(Date.parse(ahora)) ||
    Date.parse(cerrada) > Date.parse(ahora) ||
    diaLima(cerrada) !== diaLima(ahora)
  )
    return "Solo un turno cerrado hoy en Lima puede reabrirse.";
  if (otroAbierto) return "El operador ya tiene otro turno abierto.";
  if (motivo.trim().length < 3 || motivo.trim().length > 240)
    return "Indica un motivo de 3 a 240 caracteres.";
  return "";
}
export const mediosCaja = [
  "efectivo",
  "tarjeta",
  "transferencia",
  "yape",
  "plin",
  "billetera",
] as const;
export type MedioCaja = (typeof mediosCaja)[number];
export type CobroPrueba = {
  medio: MedioCaja;
  importe: string;
  operacion: string;
};
export function importeCentimos(valor: string) {
  if (!/^\d{1,10}(?:[.,]\d{1,2})?$/.test(valor)) return null;
  const [a, b = ""] = valor.replace(",", ".").split(".");
  const n = Number(a) * 100 + Number(b.padEnd(2, "0"));
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
export function validarCobroPrueba(c: CobroPrueba) {
  if (!mediosCaja.includes(c.medio) || importeCentimos(c.importe) === null)
    return "Importe o medio inválido.";
  if (
    (c.medio === "yape" || c.medio === "plin") &&
    !/^[a-zA-Z0-9-]{1,60}$/.test(c.operacion.trim())
  )
    return "Yape y Plin requieren número de operación.";
  return "";
}
export function resumenMedios(cobros: CobroPrueba[]) {
  const totales = Object.fromEntries(mediosCaja.map((m) => [m, 0])) as Record<
    MedioCaja,
    number
  >;
  for (const c of cobros) {
    if (validarCobroPrueba(c)) return null;
    totales[c.medio] += importeCentimos(c.importe)!;
  }
  const total = Object.values(totales).reduce((a, b) => a + b, 0);
  return Number.isSafeInteger(total)
    ? {
        totales,
        total,
        efectivo: totales.efectivo,
        otros: total - totales.efectivo,
      }
    : null;
}

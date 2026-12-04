export const columnasActas = [
  ["tipo", "Tipo"],
  ["registrada", "Fecha"],
  ["placa", "Placa"],
  ["cliente", "Cliente"],
  ["kilometraje", "Kilometraje"],
  ["conforme", "Conformidad"],
] as const;
export type ColumnaActa = (typeof columnasActas)[number][0];
export const tamanoPaginaActas = 25;
export function filtrosActas(q: Record<string, string | string[] | undefined>) {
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
  const t = leer("tipo"),
    c = leer("conforme");
  const seleccion = leer("columnas");
  const columnas = seleccion
    ? columnasActas
        .map(([k]) => k)
        .filter((k) => seleccion.split(",").includes(k))
    : columnasActas.map(([k]) => k);
  const desde = fecha("desde"),
    hasta = fecha("hasta");
  const n = Number(leer("pagina"));
  return {
    tipo: t === "ingreso" || t === "salida" ? t : "",
    conforme: c === "si" || c === "no" || c === "pendiente" ? c : "",
    desde,
    hasta,
    fechaInvalida: !!(desde && hasta && desde > hasta),
    buscar: leer("buscar").trim().slice(0, 80),
    orden: leer("orden") === "asc" ? "asc" : "desc",
    pagina: Number.isSafeInteger(n) && n >= 1 && n <= 100000 ? n : 1,
    columnas: columnas.length ? columnas : (["tipo"] as ColumnaActa[]),
  };
}
export function intervaloActas(pagina: number) {
  const inicio = (pagina - 1) * tamanoPaginaActas;
  return { inicio, fin: inicio + tamanoPaginaActas - 1 };
}
export function siguienteDia(fecha: string) {
  const d = new Date(fecha + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
export function textoBusquedaActas(texto: string) {
  return texto
    .replace(/[%_\\,()."']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

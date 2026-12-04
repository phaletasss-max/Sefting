/** Solo estimaciones de interfaz; los importes oficiales serán calculados por SQL. */
export type LineaBorrador = {
  catalogoId?: string;
  catalogoTipo?: "almacenable" | "servicio";
  descripcion: string;
  cantidad: string;
  unidad: string;
  precio: string;
  descuento: string;
  afectacion: "gravado" | "exonerado";
};
export const lineaVacia = (): LineaBorrador => ({
  descripcion: "",
  cantidad: "1",
  unidad: "NIU",
  precio: "",
  descuento: "0",
  afectacion: "gravado",
});
function enteroDecimal(s: string, decimales: number): bigint | null {
  if (!new RegExp("^\\d{1,9}(?:\\.\\d{1," + decimales + "})?$").test(s))
    return null;
  const [a, b = ""] = s.split(".");
  return (
    BigInt(a) * 10n ** BigInt(decimales) + BigInt(b.padEnd(decimales, "0"))
  );
}
const redondear = (a: bigint, b: bigint) => (a + b / 2n) / b;
export function estimarLinea(l: LineaBorrador, tasa: string) {
  const c = enteroDecimal(l.cantidad, 3),
    p = enteroDecimal(l.precio, 2),
    d = enteroDecimal(l.descuento, 2),
    t = enteroDecimal(tasa, 2);
  if (
    !l.descripcion.trim() ||
    !l.unidad.trim() ||
    c === null ||
    c === 0n ||
    p === null ||
    d === null ||
    t === null ||
    t > 10000n
  )
    return null;
  const bruto = redondear(c * p, 1000n);
  if (d > bruto) return null;
  const total = bruto - d,
    subtotal =
      l.afectacion === "gravado"
        ? redondear(total * 10000n, 10000n + t)
        : total;
  if (total > 999999999999n) return null;
  return {
    subtotal: Number(subtotal),
    igv: Number(total - subtotal),
    total: Number(total),
    descuento: Number(d),
  };
}
export function estimarCotizacion(lineas: LineaBorrador[], tasa: string) {
  if (!lineas.length || lineas.length > 100) return null;
  let total = 0,
    subtotal = 0,
    igv = 0,
    descuento = 0;
  for (const l of lineas) {
    const r = estimarLinea(l, tasa);
    if (!r) return null;
    total += r.total;
    subtotal += r.subtotal;
    igv += r.igv;
    descuento += r.descuento;
  }
  return total > 999999999999 ? null : { total, subtotal, igv, descuento };
}
export function filtrosCotizaciones(
  q: Record<string, string | string[] | undefined>,
) {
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
  const e = leer("estado"),
    c = leer("columnas"),
    p = Number(leer("pagina"));
  return {
    buscar: leer("buscar")
      .trim()
      .slice(0, 80)
      .replace(/[%_\\]/g, " "),
    estado: e === "rechazada" || e === "vigente" ? e : "",
    desde,
    hasta,
    hastaExclusiva: fin?.toISOString().slice(0, 10) ?? "",
    rangoInvalido: !!(desde && hasta && desde > hasta),
    orden: leer("orden") === "asc" ? "asc" : "desc",
    columnas: c === "compacta" || c === "importes" ? c : "todas",
    pagina: Number.isSafeInteger(p) && p >= 1 && p <= 100000 ? p : 1,
  };
}
export function rangoCotizaciones(pagina: number) {
  return { inicio: (pagina - 1) * 25, fin: pagina * 25 - 1 };
}

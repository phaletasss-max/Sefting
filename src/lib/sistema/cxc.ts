/**
 * Cuentas por cobrar (PT-28.2). La base (`cuentas_por_cobrar_erp`) calcula saldos, tramos
 * y totales sin límite; aquí se leen los filtros y se valida la respuesta.
 */
import { z } from "zod";

export const tramos = ["0–30", "31–60", "61–90", "Más de 90"] as const;

export function diaLima(fecha: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(fecha);
}

type Params = Record<string, string | string[] | undefined>;

export function filtrosCxc(q: Params) {
  const uno = (k: string) => {
    const v = q[k];
    return (Array.isArray(v) ? v[0] : v) ?? "";
  };
  const buscar = uno("buscar").trim().slice(0, 80);
  const tramo = /^[0-3]$/.test(uno("tramo")) ? Number(uno("tramo")) : null;
  const p = Number(uno("pagina") || "1");
  const hoy = diaLima(new Date());
  const corte = uno("corte");
  return {
    vista: uno("vista") === "ruc" ? ("ruc" as const) : ("demo" as const),
    corte:
      /^\d{4}-\d{2}-\d{2}$/.test(corte) &&
      !Number.isNaN(Date.parse(corte + "T00:00:00Z")) &&
      corte <= hoy
        ? corte
        : "",
    buscar,
    tramo,
    pagina: Number.isSafeInteger(p) && p > 0 && p <= 10000 ? p : 1,
  };
}
export type FiltrosCxc = ReturnType<typeof filtrosCxc>;

/** Parámetros de URL de los filtros, sin los vacíos ni los valores por defecto. */
export function parametrosCxc(f: FiltrosCxc, pagina?: number) {
  const p = new URLSearchParams();
  if (f.vista === "ruc") p.set("vista", "ruc");
  if (f.corte) p.set("corte", f.corte);
  if (f.buscar) p.set("buscar", f.buscar);
  if (f.tramo !== null) p.set("tramo", String(f.tramo));
  if (pagina && pagina > 1) p.set("pagina", String(pagina));
  return p;
}

const monto = z.coerce.number().finite().min(0).max(99999999999.99);
const cantidad = z.coerce.number().int().min(0);
const cuatro = z.array(monto).length(4);

export const respuestaCxc = z.object({
  corte: z.string(),
  vista: z.enum(["demo", "ruc"]),
  total: monto,
  cantidad_total: cantidad,
  saldos: cuatro,
  total_filtrado: monto,
  cantidad: cantidad,
  clientes: z.array(
    z.object({
      cliente_id: z.uuid().nullable(),
      cliente: z.string(),
      documento: z.string().nullable(),
      tramos: cuatro,
      total: monto,
      ventas: cantidad,
      saldo_favor: monto,
    }),
  ),
  ventas: z.array(
    z.object({
      id: z.uuid(),
      numero: z.number().int(),
      registrada: z.string(),
      cliente_id: z.uuid().nullable(),
      cliente: z.string(),
      documento: z.string().nullable(),
      placa: z.string().nullable(),
      total: monto,
      saldo: monto,
      dias: cantidad,
      tramo: z.number().int().min(0).max(3),
    }),
  ),
});
export type ReporteCxc = z.infer<typeof respuestaCxc>;

const c = (n: number) => Math.round(n * 100);

/** Comprueba que los tramos y clientes sumen el total filtrado (al céntimo). */
export function reporteCuadra(r: ReporteCxc) {
  const tramosTotal = r.saldos.reduce((s, n) => s + c(n), 0);
  const clientesTotal = r.clientes.reduce((s, k) => s + c(k.total), 0);
  const clientesTramos = r.clientes.every(
    (k) => k.tramos.reduce((s, n) => s + c(n), 0) === c(k.total),
  );
  return (
    tramosTotal === c(r.total_filtrado) &&
    clientesTotal === c(r.total_filtrado) &&
    clientesTramos &&
    c(r.total_filtrado) <= c(r.total)
  );
}

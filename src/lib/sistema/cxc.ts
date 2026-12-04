import { z } from "zod";
export const tramos = ["0–30", "31–60", "61–90", "Más de 90"] as const;
export const ventaCxc = z.object({
  id: z.uuid(),
  numero: z.number().int(),
  cliente: z.string(),
  documento: z.string().nullable(),
  placa: z.string().nullable(),
  registrada: z.string(),
  total: z.number().finite().positive(),
  saldo: z.number().finite().positive(),
  anulada: z.null(),
});
export type VentaCxc = z.infer<typeof ventaCxc> & { clienteId: string | null };
export function diaLima(fecha: Date) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(fecha);
}
export function antiguedad(registrada: string, hoy: string) {
  const fecha = new Date(registrada);
  if (!Number.isFinite(fecha.getTime())) return null;
  const dias =
    (Date.parse(hoy + "T00:00:00Z") -
      Date.parse(diaLima(fecha) + "T00:00:00Z")) /
    86400000;
  if (!Number.isSafeInteger(dias) || dias < 0) return null;
  return { dias, tramo: dias <= 30 ? 0 : dias <= 60 ? 1 : dias <= 90 ? 2 : 3 };
}
export function filtrosCxc(q: Record<string, string | string[] | undefined>) {
  const buscar =
    typeof q.buscar === "string" ? q.buscar.trim().slice(0, 80) : "";
  const tramo =
    typeof q.tramo === "string" && /^[0-3]$/.test(q.tramo)
      ? Number(q.tramo)
      : null;
  const p = typeof q.pagina === "string" ? Number(q.pagina) : 1;
  return {
    buscar,
    tramo,
    pagina: Number.isSafeInteger(p) && p > 0 && p <= 1000 ? p : 1,
  };
}
export function reporteCxc(ventas: VentaCxc[], hoy: string, f: filtrosCxcTipo) {
  const filas = [];
  const ids = new Set<string>();
  for (const v of ventas) {
    const edad = antiguedad(v.registrada, hoy),
      saldo = Math.round(v.saldo * 100);
    if (
      !edad ||
      !Number.isSafeInteger(saldo) ||
      saldo <= 0 ||
      saldo > Math.round(v.total * 100) ||
      ids.has(v.id)
    )
      return null;
    ids.add(v.id);
    filas.push({ ...v, ...edad, centimos: saldo });
  }
  const total = filas.reduce((s, v) => s + v.centimos, 0);
  if (!Number.isSafeInteger(total)) return null;
  const texto = f.buscar.toLocaleLowerCase("es-PE");
  const filtradas = filas.filter(
    (v) =>
      (f.tramo === null || v.tramo === f.tramo) &&
      (!texto ||
        [v.cliente, v.documento, v.placa, "NV-" + v.numero].some((t) =>
          t?.toLocaleLowerCase("es-PE").includes(texto),
        )),
  );
  const grupos = new Map<
    string,
    {
      clienteId: string | null;
      cliente: string;
      tramos: number[];
      total: number;
      ventas: number;
    }
  >();
  const saldos = [0, 0, 0, 0];
  for (const v of filtradas) {
    const k = v.clienteId ?? v.id;
    const g = grupos.get(k) ?? {
      clienteId: v.clienteId,
      cliente: v.cliente,
      tramos: [0, 0, 0, 0],
      total: 0,
      ventas: 0,
    };
    g.total += v.centimos;
    g.tramos[v.tramo] += v.centimos;
    g.ventas++;
    grupos.set(k, g);
    saldos[v.tramo] += v.centimos;
  }
  return {
    total,
    filtradas,
    saldos,
    clientes: [...grupos.values()].sort((a, b) => b.total - a.total),
    totalFiltrado: saldos.reduce((a, b) => a + b, 0),
  };
}
type filtrosCxcTipo = ReturnType<typeof filtrosCxc>;

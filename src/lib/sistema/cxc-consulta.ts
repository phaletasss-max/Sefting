import "server-only";
import { z } from "zod";
import type { requireAccess } from "./auth";
import { ventaCxc, reporteCxc, diaLima, filtrosCxc } from "./cxc";
type Client = Awaited<ReturnType<typeof requireAccess>>["client"];
export async function consultarCxc(
  client: Client,
  f: ReturnType<typeof filtrosCxc>,
) {
  const q = await client
    .from("resumen_ventas_taller")
    .select(
      "id,numero,cliente,documento,placa,registrada,total,saldo,anulada",
      { count: "exact" },
    )
    .is("anulada", null)
    .gt("saldo", 0)
    .order("registrada")
    .order("id")
    .limit(501);
  if (q.error || q.count === null) return { estado: "error" as const };
  if (q.count > 500) return { estado: "limite" as const };
  const parsed = z.array(ventaCxc).safeParse(q.data);
  if (!parsed.success || parsed.data.length !== q.count)
    return { estado: "error" as const };
  const mapa = new Map<string, string | null>();
  const esquema = z.object({
    id: z.uuid(),
    cliente_mostrador_id: z.uuid().nullable(),
    visita_id: z.uuid().nullable(),
  });
  for (let i = 0; i < parsed.data.length; i += 40) {
    const lote = parsed.data.slice(i, i + 40).map((v) => v.id);
    const v = await client
      .from("ventas_taller")
      .select("id,cliente_mostrador_id,visita_id")
      .in("id", lote);
    const p = z.array(esquema).safeParse(v.data);
    if (v.error || !p.success || p.data.length !== lote.length)
      return { estado: "error" as const };
    const visitas = [
      ...new Set(p.data.flatMap((x) => (x.visita_id ? [x.visita_id] : []))),
    ];
    const res = visitas.length
      ? await client.from("visitas").select("id,cliente_id").in("id", visitas)
      : { data: [], error: null };
    const pv = z
      .array(z.object({ id: z.uuid(), cliente_id: z.uuid() }))
      .safeParse(res.data);
    if (res.error || !pv.success || pv.data.length !== visitas.length)
      return { estado: "error" as const };
    const porVisita = new Map(pv.data.map((x) => [x.id, x.cliente_id]));
    for (const x of p.data)
      mapa.set(
        x.id,
        x.visita_id
          ? (porVisita.get(x.visita_id) ?? null)
          : x.cliente_mostrador_id,
      );
  }
  if (mapa.size !== parsed.data.length) return { estado: "error" as const };
  const hoy = diaLima(new Date());
  const reporte = reporteCxc(
    parsed.data.map((v) => ({ ...v, clienteId: mapa.get(v.id) ?? null })),
    hoy,
    f,
  );
  return reporte
    ? { estado: "ok" as const, reporte, hoy }
    : { estado: "error" as const };
}

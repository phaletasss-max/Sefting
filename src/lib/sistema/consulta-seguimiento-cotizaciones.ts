import "server-only";
import type { requireAccess } from "./auth";
import { z } from "zod";
import {
  filaSeguimiento,
  type FilaSeguimiento,
  type FiltroSeguimiento,
} from "./seguimiento-cotizaciones";
type Client = Awaited<ReturnType<typeof requireAccess>>["client"];
export async function consultarSeguimiento(
  client: Client,
  f: FiltroSeguimiento,
) {
  const vendedores = await client.rpc("vendedores_cotizaciones_erp");
  const nombres = z
    .array(z.object({ id: z.uuid(), nombre: z.string() }))
    .safeParse(vendedores.data);
  if (vendedores.error || !nombres.success) return null;
  const filas: FilaSeguimiento[] = [],
    ids = new Set<string>();
  let total: number | null = null;
  const pagina = 500,
    max = 10000;
  do {
    let q = client
      .from("cotizaciones_erp")
      .select(
        "id,vendedor_id,estado,enviada_en,aprobada_en,rechazada,vence,reemplazada_por",
        { count: "exact" },
      )
      .eq("presupuesto_global", false)
      .gte("enviada_en", f.inicio + "T00:00:00-05:00")
      .lt("enviada_en", f.fin + "T00:00:00-05:00");
    if (f.vendedor) q = q.eq("vendedor_id", f.vendedor);
    const r = await q
      .order("enviada_en")
      .order("id")
      .range(filas.length, filas.length + pagina - 1);
    const lote = z.array(filaSeguimiento).safeParse(r.data);
    if (
      r.error ||
      !lote.success ||
      r.count === null ||
      r.count > max ||
      (total !== null && r.count !== total)
    )
      return null;
    total = r.count;
    if (!lote.data.length && filas.length < total) return null;
    for (const x of lote.data) {
      if (ids.has(x.id)) return null;
      ids.add(x.id);
      filas.push(x);
    }
    if (filas.length > total) return null;
  } while (filas.length < total);
  return {
    filas,
    vendedores: new Map(nombres.data.map((x) => [x.id, x.nombre])),
  };
}

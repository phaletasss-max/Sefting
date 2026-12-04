import "server-only";
import { z } from "zod";
import type { requireAccess } from "./auth";
import {
  construirCuenta,
  ventaCuenta,
  cobroCuenta,
  devolucionCuenta,
} from "./estado-cuenta";
type Client = Awaited<ReturnType<typeof requireAccess>>["client"];
export async function consultarCuenta(client: Client, id: string) {
  const cliente = await client
    .from("clientes")
    .select("id,nombre,documento")
    .eq("id", id)
    .maybeSingle();
  if (cliente.error) return { estado: "error" as const };
  if (!cliente.data) return { estado: "no_existe" as const };
  const [taller, mostrador] = await Promise.all([
    client
      .from("ventas_taller")
      .select("id,visitas!ventas_taller_visita_id_fkey!inner(cliente_id)", {
        count: "exact",
      })
      .eq("visitas.cliente_id", id)
      .limit(501),
    client
      .from("ventas_taller")
      .select("id", { count: "exact" })
      .eq("cliente_mostrador_id", id)
      .limit(501),
  ]);
  if (
    taller.error ||
    mostrador.error ||
    taller.count === null ||
    mostrador.count === null
  )
    return { estado: "error" as const };
  if (taller.count + mostrador.count > 500)
    return { estado: "limite" as const };
  if (
    taller.data.length !== taller.count ||
    mostrador.data.length !== mostrador.count
  )
    return { estado: "error" as const };
  const ids = z
    .array(z.uuid())
    .safeParse([
      ...new Set([...taller.data, ...mostrador.data].map((v) => v.id)),
    ]);
  if (!ids.success) return { estado: "error" as const };
  const ventas: z.infer<typeof ventaCuenta>[] = [],
    cobros: z.infer<typeof cobroCuenta>[] = [],
    dev: z.infer<typeof devolucionCuenta>[] = [];
  for (let i = 0; i < ids.data.length; i += 40) {
    const lote = ids.data.slice(i, i + 40);
    const [v, c, d] = await Promise.all([
      client
        .from("resumen_ventas_taller")
        .select(
          "id,numero,registrada,total,cobrado,cobrado_bruto,devuelto,saldo,anulada",
          { count: "exact" },
        )
        .in("id", lote),
      client
        .from("ventas_taller_cobros")
        .select("id,venta_id,importe,registrado,medio", { count: "exact" })
        .in("venta_id", lote)
        .limit(501),
      client
        .from("devoluciones_mostrador")
        .select("id,venta_id,importe,registrada", { count: "exact" })
        .in("venta_id", lote),
    ]);
    if (
      v.error ||
      c.error ||
      d.error ||
      v.count === null ||
      c.count === null ||
      d.count === null
    )
      return { estado: "error" as const };
    if (c.count > 500 || cobros.length + c.count > 2000)
      return { estado: "limite" as const };
    if (
      v.data.length !== lote.length ||
      c.data.length !== c.count ||
      d.data.length !== d.count
    )
      return { estado: "error" as const };
    const pv = z.array(ventaCuenta).safeParse(v.data),
      pc = z.array(cobroCuenta).safeParse(c.data),
      pd = z.array(devolucionCuenta).safeParse(d.data);
    if (!pv.success || !pc.success || !pd.success)
      return { estado: "error" as const };
    ventas.push(...pv.data);
    cobros.push(...pc.data);
    dev.push(...pd.data);
  }
  const cuenta = construirCuenta(ventas, cobros, dev);
  if (!cuenta) return { estado: "error" as const };
  return { estado: "ok" as const, cliente: cliente.data, cuenta };
}

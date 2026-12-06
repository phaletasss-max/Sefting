import type { requireAccess } from "@/lib/sistema/auth";
import { estadosAdelanto } from "@/lib/sistema/adelantos";
import { sol } from "@/lib/sistema/taller";
import { BotonAplicarAdelanto } from "./formularios";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/**
 * Adelantos y saldos a favor del cliente que aún pueden aplicarse a esta venta (PT-28.1).
 * Solo se muestran a admin y caja cuando la venta tiene saldo.
 */
export async function AdelantosVenta({
  client,
  venta,
  puedeAplicar,
}: {
  client: Client;
  venta: string;
  puedeAplicar: boolean;
}) {
  const { data: v } = await client
    .from("ventas_taller")
    .select("cotizacion_id,visita_id,cliente_mostrador_id")
    .eq("id", venta)
    .maybeSingle();
  if (!v) return null;
  let cliente: string | null = v.cliente_mostrador_id;
  if (!cliente && v.visita_id) {
    const { data } = await client
      .from("visitas")
      .select("cliente_id")
      .eq("id", v.visita_id)
      .maybeSingle();
    cliente = data?.cliente_id ?? null;
  }
  const condiciones = [
    cliente && `cliente_id.eq.${cliente}`,
    v.cotizacion_id && `cotizacion_id.eq.${v.cotizacion_id}`,
    v.visita_id && `visita_id.eq.${v.visita_id}`,
  ].filter(Boolean);
  if (!condiciones.length) return null;
  const { data, error } = await client
    .from("resumen_adelantos_erp")
    .select("id,codigo,documento,disponible,estado")
    .in("estado", ["vigente", "saldo_favor"])
    .gt("disponible", 0)
    .or(condiciones.join(","))
    .order("registrado")
    .limit(20);
  if (error)
    return (
      <p role="alert" className="erp-notice">
        No se pudieron consultar los adelantos del cliente.
      </p>
    );
  if (!data?.length) return null;
  return (
    <div className="erp-card erp-panel">
      <h3>Adelantos y saldo a favor del cliente</h3>
      <ul className="space-y-2">
        {data.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center gap-2">
            <span>
              {a.codigo} · {a.documento} · Disponible {sol.format(a.disponible)}{" "}
              · {estadosAdelanto[a.estado as keyof typeof estadosAdelanto]}
            </span>
            {puedeAplicar && (
              <BotonAplicarAdelanto
                adelanto={a.id}
                venta={venta}
                etiqueta="Aplicar a esta venta"
              />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

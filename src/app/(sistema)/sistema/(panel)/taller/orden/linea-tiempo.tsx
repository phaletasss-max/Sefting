import type { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";
import { esEstadoOrden, etiquetasOrden } from "@/lib/sistema/orden-trabajo";
import { AgregarNotaOrden } from "./formularios";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

const titulos: Record<string, string> = {
  apertura: "Orden abierta",
  estado: "Cambio de estado",
  asignacion: "Mecánicos",
  ubicacion: "Bahía y fecha prometida",
  cotizacion: "Cotización",
  cobro: "Cobro",
  acta: "Acta",
  nota: "Nota",
};

function estado(valor: string | null) {
  if (!valor) return "";
  return esEstadoOrden(valor) ? etiquetasOrden[valor] : valor;
}

/** Línea de tiempo de la orden (bitácora inmutable ot_eventos), con usuario y hora. */
export async function LineaTiempoOrden({
  client,
  profile,
  visita,
  abierta,
}: {
  client: Acceso["client"];
  profile: Acceso["profile"];
  visita: string;
  abierta: boolean;
}) {
  const orden = await client
    .from("ordenes_trabajo")
    .select("id")
    .eq("visita_id", visita)
    .maybeSingle();
  const eventos = orden.data
    ? await client
        .from("ot_eventos")
        .select(
          "id,tipo,estado_anterior,estado_nuevo,detalle,actor_id,registrado,historico",
        )
        .eq("orden_id", orden.data.id)
        .order("registrado")
        .order("secuencia")
        .limit(300)
    : null;
  const ids = [
    ...new Set(
      (eventos?.data ?? []).map((e) => e.actor_id).filter(Boolean) as string[],
    ),
  ];
  const nombres = new Map<string, string>(
    ids.length
      ? ((
          (await client.rpc("nombres_actores_ot", { p_ids: ids })).data as
            { id: string; nombre: string }[] | null
        )?.map((p) => [p.id, p.nombre]) ?? [])
      : [],
  );
  return (
    <section className="erp-panel erp-card" id="linea-tiempo">
      <h2>Línea de tiempo de la orden</h2>
      <p className="erp-muted text-sm">
        Bitácora que no se edita ni se borra: cada cambio con su usuario y hora
        de Lima.
      </p>
      {(orden.error || eventos?.error) && (
        <p role="alert" className="erp-notice">
          No se pudo consultar la línea de tiempo.
        </p>
      )}
      <ol className="space-y-2 border-l border-slate-400/50 pl-4">
        {(eventos?.data ?? []).map((e) => (
          <li key={e.id}>
            <strong>
              {e.tipo === "estado" && e.estado_nuevo
                ? (e.estado_anterior ? estado(e.estado_anterior) + " → " : "") +
                  estado(e.estado_nuevo)
                : (titulos[e.tipo] ?? e.tipo)}
            </strong>
            {e.detalle && <p className="whitespace-pre-line">{e.detalle}</p>}
            <p className="erp-muted text-sm">
              {dateTime.format(new Date(e.registrado))} ·{" "}
              {e.actor_id
                ? (nombres.get(e.actor_id) ?? "Usuario del sistema")
                : e.historico
                  ? "Registro anterior a la bitácora"
                  : "Sistema"}
            </p>
          </li>
        ))}
      </ol>
      {abierta && orden.data && profile.rol !== "caja" && (
        <AgregarNotaOrden visita={visita} orden={orden.data.id} />
      )}
    </section>
  );
}

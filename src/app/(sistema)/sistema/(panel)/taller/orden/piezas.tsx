import type { requireAccess } from "@/lib/sistema/auth";
import { textoPiezaRetirada } from "@/lib/sistema/actas";
import { AnularPieza, RegistrarPieza } from "./formularios";

type Acceso = Awaited<ReturnType<typeof requireAccess>>;

/** Piezas retiradas de la orden; el acta de salida las lista. */
export async function PiezasRetiradas({
  client,
  profile,
  visita,
  orden,
  abierta,
}: {
  client: Acceso["client"];
  profile: Acceso["profile"];
  visita: string;
  orden: string;
  abierta: boolean;
}) {
  const { data, error } = await client
    .from("ot_piezas_retiradas")
    .select(
      "id,descripcion,cantidad,unidad,cliente_se_lleva,observacion,anulada,motivo_anulacion",
    )
    .eq("orden_id", orden)
    .order("registrada");
  const supervisa = ["admin", "vendedor"].includes(profile.rol);
  return (
    <div className="mt-4">
      <h3 className="font-semibold">Piezas retiradas</h3>
      {error && (
        <p className="erp-notice" role="alert">
          No se pudieron consultar las piezas retiradas.
        </p>
      )}
      {!data?.length && !error && (
        <p className="erp-muted text-sm">Sin piezas retiradas registradas.</p>
      )}
      <ul className="space-y-1">
        {(data ?? []).map((p) => (
          <li key={p.id} className={p.anulada ? "erp-muted" : undefined}>
            {p.anulada ? <s>{textoPieza(p)}</s> : textoPieza(p)}
            {p.observacion && <> · {p.observacion}</>}
            {p.anulada && <> · Anulada: {p.motivo_anulacion}</>}
            {!p.anulada && abierta && supervisa && (
              <AnularPieza visita={visita} pieza={p.id} />
            )}
          </li>
        ))}
      </ul>
      {abierta && profile.rol !== "caja" && (
        <RegistrarPieza visita={visita} orden={orden} />
      )}
    </div>
  );
}

function textoPieza(p: {
  descripcion: string;
  cantidad: number | string;
  unidad: string;
  cliente_se_lleva: boolean;
}) {
  return textoPiezaRetirada({ ...p, cantidad: Number(p.cantidad) });
}

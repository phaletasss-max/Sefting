import type { requireAccess } from "@/lib/sistema/auth";
import { usd } from "@/lib/sistema/moneda";
import { BotonMonedaCotizacion } from "./formularios";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/**
 * Moneda de la cotización (PT-28.3): en borrador se expresa en dólares con el tipo de cambio
 * de hoy. La venta que nace de ella queda en dólares con el tipo de cambio del día de la venta.
 */
export async function MonedaCotizacion({
  client,
  cotizacion,
  rol,
  total,
}: {
  client: Client;
  cotizacion: string;
  rol: string;
  total: number;
}) {
  const { data: c } = await client
    .from("cotizaciones_erp")
    .select("estado,moneda,tipo_cambio,fecha_tipo_cambio")
    .eq("id", cotizacion)
    .maybeSingle();
  if (!c) return null;
  const enDolares = c.moneda === "USD";
  const puedeCambiar =
    ["admin", "vendedor"].includes(rol) && c.estado === "borrador";
  if (!enDolares && !puedeCambiar) return null;
  return (
    <section className="erp-panel erp-card" id="moneda">
      <h2>Moneda</h2>
      {enDolares ? (
        <p>
          Cotización en dólares:{" "}
          <strong>{usd.format(total / Number(c.tipo_cambio))}</strong>{" "}
          referencial al tipo de cambio {c.tipo_cambio} del{" "}
          {c.fecha_tipo_cambio}. La venta usará el tipo de cambio del día en que
          se registre.
        </p>
      ) : (
        <p className="erp-muted">Cotización en soles.</p>
      )}
      {puedeCambiar && (
        <BotonMonedaCotizacion
          cotizacion={cotizacion}
          moneda={enDolares ? "PEN" : "USD"}
          etiqueta={
            enDolares
              ? "Volver a soles"
              : "Expresar en dólares (tipo de cambio de hoy)"
          }
        />
      )}
    </section>
  );
}

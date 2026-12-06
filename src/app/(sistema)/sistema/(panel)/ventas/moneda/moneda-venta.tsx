import { randomUUID } from "node:crypto";
import type { requireAccess } from "@/lib/sistema/auth";
import { usd } from "@/lib/sistema/moneda";
import { BotonMonedaVenta, FormularioCobroMoneda } from "./formularios";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/**
 * Moneda de la venta (PT-28.3): saldo en dólares, cambio de moneda antes de cobrar y
 * cobro en otra moneda con el tipo de cambio del día.
 */
export async function MonedaVenta({
  client,
  venta,
  rol,
  saldo,
  conCobros,
  conComprobante,
}: {
  client: Client;
  venta: string;
  rol: string;
  saldo: number;
  conCobros: boolean;
  conComprobante: boolean;
}) {
  const { data: v } = await client
    .from("ventas_taller")
    .select("moneda,tipo_cambio,fecha_tipo_cambio,total_moneda,anulada")
    .eq("id", venta)
    .maybeSingle();
  if (!v || v.anulada) return null;
  const enDolares = v.moneda === "USD";
  const resumen = enDolares
    ? (
        await client
          .from("resumen_moneda_ventas")
          .select("cobrado_moneda,saldo_moneda,diferencia_cambio")
          .eq("venta_id", venta)
          .maybeSingle()
      ).data
    : null;
  const puedeCambiar =
    ["admin", "vendedor"].includes(rol) && !conCobros && !conComprobante;
  const puedeCobrar = ["admin", "caja"].includes(rol) && saldo > 0;
  if (!enDolares && !puedeCambiar && !puedeCobrar) return null;
  return (
    <section className="erp-panel erp-card" id="moneda">
      <h2>Moneda</h2>
      {enDolares ? (
        <p>
          Venta en dólares: <strong>{usd.format(v.total_moneda)}</strong> al
          tipo de cambio {v.tipo_cambio} del {v.fecha_tipo_cambio}
          {resumen &&
            ` · Cobrado ${usd.format(resumen.cobrado_moneda)} · Saldo ${usd.format(resumen.saldo_moneda)}`}
        </p>
      ) : (
        <p className="erp-muted">Venta en soles.</p>
      )}
      {puedeCambiar && (
        <BotonMonedaVenta
          venta={venta}
          moneda={enDolares ? "PEN" : "USD"}
          etiqueta={
            enDolares
              ? "Volver a soles"
              : "Expresar en dólares (tipo de cambio de hoy)"
          }
        />
      )}
      {puedeCobrar && (
        <>
          <h3>{enDolares ? "Registrar cobro" : "Cobro en dólares"}</h3>
          <FormularioCobroMoneda
            venta={venta}
            intento={randomUUID()}
            monedaVenta={enDolares ? "USD" : "PEN"}
          />
        </>
      )}
    </section>
  );
}

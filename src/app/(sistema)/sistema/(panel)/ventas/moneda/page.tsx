import { AvisoCorte } from "@/components/sistema/aviso-corte";
import { numeroVenta } from "@/lib/sistema/ventas";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { diaLima } from "@/lib/sistema/cxc";
import { fuentesTipoCambio, usd } from "@/lib/sistema/moneda";
import { dateTime, sol } from "@/lib/sistema/taller";
import { FormularioTipoCambio } from "./formularios";

export default async function Moneda() {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja"].includes(profile.rol)) notFound();
  const hoy = diaLima(new Date());
  const [tipos, ventas] = await Promise.all([
    client
      .from("tipos_cambio_erp")
      .select("id,fecha,compra,venta,fuente,motivo_correccion")
      .order("fecha", { ascending: false })
      .limit(30),
    client
      .from("resumen_moneda_ventas")
      .select(
        "venta_id,numero,cliente,registrada,tipo_cambio,total,total_moneda,cobrado_moneda,saldo_moneda,diferencia_cambio,anulada",
        { count: "exact" },
      )
      .order("registrada", { ascending: false })
      .limit(50),
  ]);
  const deHoy = tipos.data?.find((t) => t.fecha === hoy);
  return (
    <>
      <p className="erp-label">FINANZAS</p>
      <h1>Dólares y tipo de cambio</h1>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <p className="erp-muted">
        Los importes del sistema siguen en soles. Una cotización o venta en
        dólares guarda su tipo de cambio y su total en dólares; sus cobros se
        convierten con el tipo de cambio del día del cobro. El criterio contable
        (tipo compra o venta y diferencia de cambio) está por confirmar con el
        contador.
      </p>
      <section className="erp-panel erp-card">
        <h2>Tipo de cambio de hoy ({hoy})</h2>
        {deHoy ? (
          <p>
            Compra <strong>{deHoy.compra}</strong> · Venta{" "}
            <strong>{deHoy.venta}</strong> ·{" "}
            {fuentesTipoCambio[deHoy.fuente as keyof typeof fuentesTipoCambio]}
          </p>
        ) : (
          <p className="erp-notice" role="status">
            Aún no se registra el tipo de cambio de hoy: no se puede vender ni
            cobrar en dólares.
          </p>
        )}
        {profile.rol === "admin" && <FormularioTipoCambio hoy={hoy} />}
      </section>
      <section className="erp-panel erp-card">
        <h2>Últimos 30 días</h2>
        {tipos.error ? (
          <p role="alert">No se pudo cargar el tipo de cambio.</p>
        ) : !tipos.data.length ? (
          <p>Sin registros.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Compra</th>
                  <th>Venta</th>
                  <th>Fuente</th>
                  <th>Corrección</th>
                </tr>
              </thead>
              <tbody>
                {tipos.data.map((t) => (
                  <tr key={t.id}>
                    <td>{t.fecha}</td>
                    <td>{t.compra}</td>
                    <td>{t.venta}</td>
                    <td>
                      {
                        fuentesTipoCambio[
                          t.fuente as keyof typeof fuentesTipoCambio
                        ]
                      }
                    </td>
                    <td>{t.motivo_correccion ?? ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="erp-panel erp-card">
        <h2>Ventas en dólares</h2>
        <AvisoCorte
          total={ventas.count}
          mostrados={ventas.data?.length ?? 0}
          detalle="Son las más recientes."
        />
        {ventas.error ? (
          <p role="alert">No se pudieron cargar las ventas.</p>
        ) : !ventas.data.length ? (
          <p>No hay ventas en dólares.</p>
        ) : (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th>Venta</th>
                  <th>Fecha</th>
                  <th>T. C.</th>
                  <th>Total</th>
                  <th>Cobrado US$</th>
                  <th>Saldo US$</th>
                  <th>Dif. de cambio</th>
                </tr>
              </thead>
              <tbody>
                {ventas.data.map((v) => (
                  <tr key={v.venta_id}>
                    <td>
                      <Link
                        className="underline"
                        href={`/sistema/ventas/${v.venta_id}`}
                      >
                        {numeroVenta(v.numero)}
                      </Link>{" "}
                      · {v.cliente}
                      {v.anulada && " · Anulada"}
                    </td>
                    <td>{dateTime.format(new Date(v.registrada))}</td>
                    <td>{v.tipo_cambio}</td>
                    <td>
                      {usd.format(v.total_moneda)} ({sol.format(v.total)})
                    </td>
                    <td>{usd.format(v.cobrado_moneda)}</td>
                    <td>{usd.format(v.saldo_moneda)}</td>
                    <td>{sol.format(v.diferencia_cambio)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

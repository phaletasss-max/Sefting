import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import { consultarCxc } from "@/lib/sistema/cxc-consulta";
import { diaLima, filtrosCxc } from "@/lib/sistema/cxc";
import {
  proyectarFlujo,
  sumarDias,
  tramoFlujo,
  tramosFlujo,
  type Movimiento,
} from "@/lib/sistema/flujo-caja";
import { reporteCxp } from "@/lib/sistema/reportes-finanzas";
import { sol } from "@/lib/sistema/taller";
import { numeroVenta } from "@/lib/sistema/ventas";

const plazos = [0, 7, 15, 30, 45, 60];
const maximo = 10000;

/** PT-37.5: saldo de hoy más lo que está por cobrar y por pagar. */
export default async function Flujo({
  searchParams,
}: {
  searchParams: Promise<{ plazo?: string }>;
}) {
  const { client } = await requireAccess(true);
  const pedido = Number((await searchParams).plazo ?? 30);
  const plazo = plazos.includes(pedido) ? pedido : 30;
  const hoy = diaLima(new Date());
  const [bancos, turnos, cxc, cxp, credito] = await Promise.all([
    client.from("resumen_cuentas_bancarias").select("saldo").eq("activa", true),
    client
      .from("resumen_turnos_caja")
      .select("efectivo_esperado")
      .is("cerrada", null),
    consultarCxc(client, filtrosCxc({}), { limite: maximo, desde: 0 }),
    client.rpc("reporte_cxp_erp", { p_estado: "pendientes" }),
    client
      .from("ventas_taller")
      .select("id,credito_vence")
      .not("credito_vence", "is", null)
      .is("anulada", null)
      .order("credito_vence", { ascending: false })
      .limit(1000),
  ]);
  const pagar = reporteCxp.safeParse(cxp.data);
  const listo =
    !bancos.error &&
    !turnos.error &&
    !credito.error &&
    cxc.estado === "ok" &&
    cxc.reporte.cantidad <= maximo &&
    !cxp.error &&
    pagar.success &&
    pagar.data.cantidad <= pagar.data.filas.length;
  const encabezado = (
    <header className="erp-section-header">
      <div>
        <p className="erp-label">REPORTES</p>
        <h1>Flujo de caja proyectado</h1>
        <p className="erp-muted">
          Solo con lo que ya está registrado. No estima ventas ni gastos nuevos.
          Una deuda sin vencimiento cuenta como pago de hoy.
        </p>
      </div>
      <form className="erp-form erp-inline-form" method="get">
        <label>
          Un cliente sin fecha pactada paga en{" "}
          <select name="plazo" defaultValue={plazo}>
            {plazos.map((p) => (
              <option key={p} value={p}>
                {p === 0 ? "el mismo día" : `${p} días`}
              </option>
            ))}
          </select>
        </label>
        <button className="btn btn-outline">Ver</button>
      </form>
    </header>
  );
  if (!listo)
    return (
      <>
        {encabezado}
        <p className="erp-notice" role="alert">
          No se pudieron reunir todos los saldos. No se muestra un resultado
          incompleto: recarga la página.
        </p>
      </>
    );
  const vence = new Map(
    (credito.data as { id: string; credito_vence: string }[]).map((v) => [
      v.id,
      v.credito_vence,
    ]),
  );
  const disponible =
    bancos.data.reduce((s, b) => s + Number(b.saldo), 0) +
    turnos.data.reduce((s, t) => s + Number(t.efectivo_esperado), 0);
  const movimientos: Movimiento[] = [
    ...cxc.reporte.ventas.map((v) => ({
      tipo: "cobro" as const,
      documento: numeroVenta(v.numero),
      tercero: v.cliente,
      fecha:
        vence.get(v.id) ?? sumarDias(diaLima(new Date(v.registrada)), plazo),
      importe: v.saldo,
      ruta: `/sistema/ventas/${v.id}`,
    })),
    ...pagar.data.filas
      .filter((f) => f.saldo > 0)
      .map((f) => ({
        tipo: "pago" as const,
        documento: f.referencia,
        tercero: f.acreedor,
        // Sin vencimiento registrado se toma como pago de hoy.
        fecha: f.vence ?? hoy,
        importe: f.saldo,
        ruta:
          f.origen === "compra" ? `/sistema/compras/${f.id}` : "/sistema/cxp",
      })),
  ];
  const f = proyectarFlujo(disponible, movimientos, hoy);
  const negativo = f.inicial < 0 || f.tramos.some((t) => t.saldo < 0);
  return (
    <>
      {encabezado}
      <dl className="erp-kpis mb-5">
        {(
          [
            ["Disponible hoy", f.disponible, "Bancos y cajas abiertas"],
            ["Pagos vencidos", f.pagosVencidos, "Se descuentan ya"],
            ["Cobros atrasados", f.cobrosAtrasados, "No se suman"],
            ["En 90 días", f.tramos[2].saldo, "Saldo proyectado"],
          ] as const
        ).map(([titulo, valor, nota]) => (
          <div key={titulo} className="erp-panel erp-kpi">
            <dt>{titulo}</dt>
            <dd className="erp-kpi-valor">{sol.format(valor)}</dd>
            <dd className="erp-muted">{nota}</dd>
          </div>
        ))}
      </dl>
      {negativo && (
        <p className="erp-notice mb-5" role="status">
          Con lo registrado, el dinero no alcanza para todos los pagos. Revisa
          los cobros atrasados o reprograma pagos.
        </p>
      )}
      <section className="erp-panel erp-card mb-5">
        <h2>Proyección</h2>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Plazo</th>
                <th scope="col" className="erp-num">
                  Por cobrar
                </th>
                <th scope="col" className="erp-num">
                  Por pagar
                </th>
                <th scope="col" className="erp-num">
                  Saldo al final
                </th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Hoy, pagando lo vencido</th>
                <td className="erp-num">—</td>
                <td className="erp-num">{sol.format(f.pagosVencidos)}</td>
                <td className="erp-num">{sol.format(f.inicial)}</td>
              </tr>
              {f.tramos.map((t) => (
                <tr key={t.titulo}>
                  <th scope="row">{t.titulo}</th>
                  <td className="erp-num">{sol.format(t.cobros)}</td>
                  <td className="erp-num">{sol.format(t.pagos)}</td>
                  <td className="erp-num">
                    <strong>{sol.format(t.saldo)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="erp-panel erp-card">
        <h2>Detalle</h2>
        <TablaDatos
          id="flujo"
          titulo="Flujo de caja"
          archivo={`sefting-flujo-${hoy}`}
          columnas={[
            { id: "fecha", titulo: "Fecha esperada", tipo: "fecha" },
            { id: "tipo", titulo: "Tipo", tipo: "opcion" },
            { id: "plazo", titulo: "Plazo", tipo: "opcion", ancho: 22 },
            { id: "documento", titulo: "Documento", enlace: "ruta", ancho: 16 },
            { id: "tercero", titulo: "Cliente o proveedor", ancho: 36 },
            { id: "cobro", titulo: "Por cobrar", tipo: "dinero", total: true },
            { id: "pago", titulo: "Por pagar", tipo: "dinero", total: true },
          ]}
          filas={movimientos
            .sort((a, b) => (a.fecha < b.fecha ? -1 : 1))
            .map((m) => {
              const t = tramoFlujo(m.fecha, hoy);
              return {
                fecha: m.fecha,
                tipo: m.tipo === "cobro" ? "Por cobrar" : "Por pagar",
                plazo: t === null ? "Vencido" : tramosFlujo[t],
                documento: m.documento,
                tercero: m.tercero,
                cobro: m.tipo === "cobro" ? m.importe : null,
                pago: m.tipo === "pago" ? m.importe : null,
                ruta: m.ruta,
              };
            })}
        />
      </section>
    </>
  );
}

import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { filtroReporte, reporteVentas, avisosReporte } from "@/lib/sistema/reportes-ventas";
import { periodoActualLima } from "@/lib/sistema/regimen";
import { sol } from "@/lib/sistema/taller";

export default async function Gerencia({ searchParams }: {
  searchParams: Promise<{ vista?: string; periodo?: string }>;
}) {
  const { client } = await requireAccess(true);
  const params = await searchParams;
  const f = filtroReporte(params.vista, params.periodo);
  const q = await client.rpc("reportes_ventas_gerencia", { p_vista: f.vista, p_periodo: f.periodo });
  const datos = reporteVentas.safeParse(q.data);
  const enlace = `/sistema/reportes/gerencia/exportar?vista=${f.vista}&periodo=${f.periodo}`;
  const r = !q.error && datos.success ? datos.data : null;
  return (
    <>
      <Link href="/sistema/reportes" className="underline">Volver a reportes</Link>
      <h1>Reportes gerenciales de ventas</h1>
      <nav className="flex flex-wrap gap-3" aria-label="Otros reportes de gerencia">
        <Link href={"/sistema/reportes/gerencia/mecanicos?vista="+f.vista+"&periodo="+f.periodo} className="btn btn-outline">Ventas por responsable</Link>
        <Link href={"/sistema/reportes/gerencia/inventario?periodo="+f.periodo} className="btn btn-outline">Rotación y stock crítico</Link>
        <Link href={"/sistema/cxc?vista=" + f.vista} className="btn btn-outline">Cuentas por cobrar</Link>
        <Link href="/sistema/cxp" className="btn btn-outline">Cuentas por pagar</Link>
        <Link href="/sistema/taller/productividad" className="btn btn-outline">Productividad del taller</Link>
      </nav>
      <form method="get" className="erp-form erp-fields">
        <label>Periodo <input name="periodo" type="month" min="2000-01" max={periodoActualLima()} defaultValue={f.periodo} required /></label>
        <label>Vista <select name="vista" defaultValue={f.vista}>
          <option value="demo">General — ventas vigentes</option>
          <option value="ruc">RUC — ventas fiscales vigentes</option>
        </select></label>
        <button className="btn">Consultar</button>
      </form>
      {!r ? <p role="alert" className="erp-notice">No se pudieron consultar los reportes. Verifica las migraciones.</p> : (
        <>
          <section className="erp-panel erp-card">
            <h2>Resumen del periodo</h2>
            <p>{r.ventas} ventas · Total {sol.format(r.total)}</p>
            <p>Base de cabeceras {sol.format(r.base_cabeceras)} · Base de líneas {sol.format(r.base_lineas)}</p>
            {avisosReporte(r).map(a => <p key={a} className="erp-muted">{a}</p>)}
            <div className="flex gap-2 flex-wrap">
              <a className="btn btn-outline" href={enlace}>Excel</a>
              <a className="btn btn-outline" href={enlace + "&formato=pdf"}>PDF</a>
            </div>
          </section>
          <section className="erp-panel erp-card">
            <h2>Ventas por cliente</h2>
            <div className="erp-table-wrap"><table className="erp-table">
              <thead><tr><th>Cliente</th><th>Ventas</th><th>Total con IGV</th></tr></thead>
              <tbody>{r.clientes.map(c => <tr key={c.clave}><td>{c.nombre}</td><td>{c.ventas}</td><td>{sol.format(c.total)}</td></tr>)}</tbody>
            </table></div>
            {!r.clientes.length && <p className="erp-muted">Sin ventas en el periodo.</p>}
          </section>
          <section className="erp-panel erp-card">
            <h2>Ventas por artículo o servicio</h2>
            <div className="erp-table-wrap"><table className="erp-table">
              <thead><tr><th>Tipo</th><th>Descripción</th><th>Ventas</th><th>Líneas</th><th>Base sin IGV</th></tr></thead>
              <tbody>{r.articulos.map(a => <tr key={JSON.stringify([a.tipo,a.nombre])}><td>{a.tipo}</td><td>{a.nombre}</td><td>{a.ventas}</td><td>{a.lineas}</td><td>{sol.format(a.base)}</td></tr>)}</tbody>
            </table></div>
            {!r.articulos.length && <p className="erp-muted">Sin líneas en el periodo.</p>}
          </section>
        </>
      )}
    </>
  );
}

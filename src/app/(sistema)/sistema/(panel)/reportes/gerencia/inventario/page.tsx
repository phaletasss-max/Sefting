import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { periodoActualLima, periodoElegido } from "@/lib/sistema/regimen";
import { reporteInventario, avisosInventario } from "@/lib/sistema/reportes-inventario";

export default async function Reporte({searchParams}: {searchParams:Promise<{periodo?:string}>}) {
  const {client}=await requireAccess(true);
  const periodo=periodoElegido((await searchParams).periodo,periodoActualLima());
  const q=await client.rpc("reportes_inventario_gerencia",{p_periodo:periodo});
  const parsed=reporteInventario.safeParse(q.data);
  const r=!q.error && parsed.success ? parsed.data : null;
  const enlace="/sistema/reportes/gerencia/inventario/exportar?periodo="+periodo;
  return <>
    <Link className="underline" href="/sistema/reportes/gerencia">Volver a gerencia</Link>
    <h1>Rotación y stock crítico</h1>
    <form method="get" className="erp-form erp-fields">
      <label>Periodo <input type="month" name="periodo" min="2000-01" max={periodoActualLima()} defaultValue={periodo} required /></label>
      <button className="btn">Consultar</button>
    </form>
    {!r ? <p role="alert" className="erp-notice">No se pudo verificar el reporte. Revisa las migraciones.</p> : <>
      {avisosInventario(r).map(a=><p key={a} className="erp-muted">{a}</p>)}
      <div className="flex flex-wrap gap-2"><a className="btn btn-outline" href={enlace}>Excel</a><a className="btn btn-outline" href={enlace+"&formato=pdf"}>PDF</a></div>
      <section className="erp-panel erp-card">
        <h2>Rotación hasta {r.corte} · {r.total_rotacion} productos</h2>
        <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Producto</th><th>Unidad</th><th>Inicial</th><th>Final</th><th>Salidas</th><th>Retornos</th><th>Promedio</th><th>Rotación</th></tr></thead><tbody>
          {r.rotacion.map(a=><tr key={a.producto_id}><td>{a.nombre} · {a.producto_id}</td><td>{a.unidad}</td><td>{a.inicial}</td><td>{a.final}</td><td>{a.salidas}</td><td>{a.retornos}</td><td>{a.promedio}</td><td>{a.rotacion??"—"}</td></tr>)}
        </tbody></table></div>
        {!r.rotacion.length&&<p>Sin movimientos ni saldos en este periodo.</p>}
      </section>
      <section className="erp-panel erp-card">
        <h2>Stock crítico al {r.stock_fecha} · {r.total_criticos} productos</h2>
        <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Producto</th><th>Unidad</th><th>Físico</th><th>Reservado</th><th>Disponible</th><th>Mínimo</th><th>Sugerido</th></tr></thead><tbody>
          {r.criticos.map(a=><tr key={a.producto_id}><td>{a.nombre} · {a.producto_id}</td><td>{a.unidad}</td><td>{a.fisico}</td><td>{a.reservado}</td><td>{a.disponible}</td><td>{a.stock_minimo}</td><td>{a.sugerido}</td></tr>)}
        </tbody></table></div>
        {!r.criticos.length&&<p>Sin productos por debajo o iguales al mínimo.</p>}
      </section>
    </>}
  </>;
}

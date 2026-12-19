import Link from "next/link";
import { requireAccess } from "@/lib/sistema/auth";
import { filtroReporte } from "@/lib/sistema/reportes-ventas";
import { periodoActualLima } from "@/lib/sistema/regimen";
import { reporteMecanicos, reporteMecanicosCuadra, criterioMecanicos } from "@/lib/sistema/reportes-mecanicos";
import { sol } from "@/lib/sistema/taller";

export default async function Mecanicos({searchParams}:{searchParams:Promise<{vista?:string;periodo?:string}>}) {
  const {client}=await requireAccess(true);
  const p=await searchParams;
  const f=filtroReporte(p.vista,p.periodo);
  const q=await client.rpc("reportes_ventas_mecanicos",{p_vista:f.vista,p_periodo:f.periodo});
  const parsed=reporteMecanicos.safeParse(q.data);
  const r=!q.error&&parsed.success&&reporteMecanicosCuadra(parsed.data)?parsed.data:null;
  const url="/sistema/reportes/gerencia/mecanicos/exportar?vista="+f.vista+"&periodo="+f.periodo;
  return <>
    <Link href="/sistema/reportes/gerencia" className="underline">Volver a gerencia</Link>
    <h1>Ventas por mecánico responsable</h1>
    <p className="erp-muted">{criterioMecanicos}</p>
    <form method="get" className="erp-form erp-fields">
      <label>Periodo <input type="month" name="periodo" min="2000-01" max={periodoActualLima()} defaultValue={f.periodo} required/></label>
      <label>Vista <select name="vista" defaultValue={f.vista}><option value="demo">General</option><option value="ruc">Declaración</option></select></label>
      <button className="btn">Consultar</button>
    </form>
    {!r?<p role="alert" className="erp-notice">Reporte no disponible o sin conciliación.</p>:<section className="erp-panel erp-card">
      <h2>{r.ventas} ventas · {sol.format(r.total)}</h2>
      <div className="flex gap-2"><a className="btn btn-outline" href={url}>Excel</a><a className="btn btn-outline" href={url+"&formato=pdf"}>PDF</a></div>
      <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Responsable o grupo</th><th>Ventas</th><th>Total</th></tr></thead><tbody>
        {r.grupos.map(g=><tr key={g.responsable_id??g.grupo}><td>{g.nombre}</td><td>{g.ventas}</td><td>{sol.format(g.total)}</td></tr>)}
      </tbody></table></div>
      {!r.grupos.length&&<p>Sin ventas vigentes en el periodo.</p>}
    </section>}
  </>;
}

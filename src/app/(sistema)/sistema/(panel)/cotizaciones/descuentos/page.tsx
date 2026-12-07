import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { bandejaDescuentos,filtroBandejaDesc } from "@/lib/sistema/bandeja-descuentos";
import { dateTime,sol } from "@/lib/sistema/taller";

export default async function Bandeja({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}){
 const {client,profile}=await requireAccess(true);
 if(profile.rol!=="admin")notFound();
 const f=filtroBandejaDesc(await searchParams);
 const r=await client.rpc("bandeja_descuentos_erp",{p_estado:f.estado,p_limite:50,p_desde:f.desde});
 const p=bandejaDescuentos.safeParse(r.data);
 const href=(pagina:number,estado=f.estado)=>"/sistema/cotizaciones/descuentos?"+new URLSearchParams({estado,pagina:String(pagina)});
 return <>
   <Link href="/sistema/cotizaciones" className="underline">Volver a cotizaciones</Link>
   <h1>Autorizaciones de descuentos</h1>
   <p>Solicitudes comerciales, separadas de la aceptación del cliente. La decisión se realiza en el detalle de la revisión vigente.</p>
   <nav className="flex flex-wrap gap-2" aria-label="Estado de solicitudes">
    <Link href={href(1,"pendientes")} className={f.estado==="pendientes"?"btn":"btn btn-outline"}>Pendientes</Link>
    <Link href={href(1,"historial")} className={f.estado==="historial"?"btn":"btn btn-outline"}>Historial</Link>
   </nav>
   {r.error||!p.success?<p role="alert" className="erp-notice">No se pudo consultar la bandeja.</p>:<section className="erp-panel erp-card">
    <p>{p.data.cantidad} solicitudes · Página {f.pagina}</p>
    {p.data.filas.length===0?<p>No hay solicitudes en esta página.</p>:<div className="erp-table-wrap"><table className="erp-table">
     <thead><tr><th>Cotización</th><th>Solicitante</th><th>Descuento solicitado</th><th>Motivo</th><th>Estado</th><th>Acción</th></tr></thead>
     <tbody>{p.data.filas.map(x=><tr key={x.id}>
      <td>{x.codigo} · v{x.version} · rev. {x.revision}</td>
      <td>{x.solicitado_por} · {dateTime.format(new Date(x.solicitado_en))}</td>
      <td>{sol.format(x.descuento)} ({x.porcentaje}%) · tope {x.tope}% · máximo por línea {x.max_linea}%</td>
      <td className="whitespace-pre-wrap break-words">{x.motivo_solicitud}</td>
      <td>{x.estado==="pendiente"&&!x.resoluble?"Obsoleta":x.estado}
       {x.resuelto_por&&<p>{x.resuelto_por} · {x.motivo_resolucion}</p>}
      </td>
      <td><Link className="underline" href={"/sistema/cotizaciones/"+x.cotizacion_id}>{x.resoluble?"Revisar y resolver":"Ver cotización"}</Link></td>
     </tr>)}</tbody>
    </table></div>}
    <div className="flex gap-3">
     {f.pagina>1&&<Link className="btn btn-outline" href={href(f.pagina-1)}>Anterior</Link>}
     {f.desde+p.data.filas.length<p.data.cantidad&&f.pagina<2001&&<Link className="btn btn-outline" href={href(f.pagina+1)}>Siguiente</Link>}
    </div>
   </section>}
 </>;
}

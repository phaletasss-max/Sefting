import {randomUUID} from "node:crypto";
import Link from "next/link";
import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {contextoAdicional,borradoresAdicionales,alcanceConsolidado} from "@/lib/sistema/adicional-ot";
import {dateTime,sol} from "@/lib/sistema/taller";
import {GestionAdicional} from "./gestion";
import {ResumenAlcance} from "./resumen-alcance";
import {CierreServicios} from "./cierre-servicios";
import {EnlaceCliente} from "./enlace-cliente";
import {RevisionEjecucion} from "./revision-ejecucion";
import {historialRevision} from "@/lib/sistema/revision-ejecucion";

export default async function Adicionales({params}:{params:Promise<{id:string}>}){
 const {client,profile}=await requireAccess();
 const id=z.uuid().safeParse((await params).id);
 if(!id.success||!["admin","vendedor"].includes(profile.rol))notFound();
 const [c,h,a,cierre,revisiones]=await Promise.all([client.rpc("contexto_adicional_ot_erp",{p_orden:id.data}),client.rpc("borradores_adicionales_ot_erp",{p_orden:id.data}),client.rpc("alcance_consolidado_ot_erp",{p_orden:id.data}),client.rpc("cierre_adicional_ot_erp",{p_orden:id.data}),client.rpc("historial_revision_ejecucion_ot_erp",{p_orden:id.data})]);
 const historial=historialRevision.safeParse(revisiones.data);
 const ultima=!revisiones.error&&historial.success?historial.data.revisiones[0]:undefined;
 const cerrado=z.object({venta:z.uuid(),total:z.number()}).safeParse(cierre.data);
 const alcance=alcanceConsolidado.safeParse(a.data);
 const ctx=contextoAdicional.safeParse(c.data),hist=borradoresAdicionales.safeParse(h.data);
 return <>
  <Link className="underline" href={ctx.success?"/sistema/taller/visita/"+ctx.data.visita:"/sistema/taller"}>Volver al taller</Link>
  <h1>Cotizaciones adicionales de la OT</h1>
  <p className="erp-notice">La revisión comercial y la respuesta del cliente se registran por separado. Los adicionales aprobados todavía requieren conversión consolidada y no autorizan consumo de stock.</p>
  {cerrado.success?<p role="status">Cierre registrado: <Link className="underline" href={"/sistema/ventas/"+cerrado.data.venta}>Ver venta {sol.format(cerrado.data.total)}</Link></p>:!a.error&&alcance.success?<ResumenAlcance datos={alcance.data}/>:<p className="erp-muted">No hay alcance comercial conciliable.</p>}
  {!cierre.error&&!cerrado.success&&profile.rol==="admin"&&alcance.success&&alcance.data.habilitado&&alcance.data.estado_ot==="terminado"&&alcance.data.pendientes===0&&alcance.data.obsoletos===0&&!revisiones.error&&historial.success&&(ultima?ultima.vigente:alcance.data.lineas.some(l=>l.autorizada&&l.origen==="adicional"))&&<CierreServicios key={ultima?.id??alcance.data.principal} datos={alcance.data} solicitud={randomUUID()} revision={ultima}/>}
  <section className="erp-panel erp-card" id="revisiones-ejecucion"><h2>Historial de revisiones de ejecución</h2>
  {revisiones.error||!historial.success?<p role="alert">No se pudo consultar el historial de ejecución.</p>:<><p>{historial.data.cantidad} revisiones registradas{historial.data.cantidad>20?" · últimas 20":""}.</p>
  {historial.data.revisiones.map(r=><details key={r.id}><summary>{dateTime.format(new Date(r.fecha))} · {r.operador} · {sol.format(r.total)} · {r.vigente?"Alcance sin cambios":"Histórica / revisar"}</summary><ul>{r.lineas.map(l=><li key={l.clave}>{l.descripcion} · {l.estado}{l.motivo?" · "+l.motivo:""}</li>)}</ul></details>)}</>}
  </section>
  {!cierre.error&&!cerrado.success&&profile.rol==="admin"&&alcance.success&&alcance.data.estado_ot==="terminado"&&alcance.data.pendientes===0&&alcance.data.obsoletos===0&&alcance.data.lineas.some(l=>l.autorizada)&&<RevisionEjecucion datos={alcance.data} solicitud={randomUUID()}/>}
  {ctx.success&&!c.error&&<Link className="btn" href={"/sistema/cotizaciones/nueva?orden="+id.data}>Nuevo borrador adicional</Link>}
  {h.error||!hist.success?<p role="alert">No se pudo consultar el historial.</p>:hist.data.length===0?<p>Sin borradores adicionales.</p>:hist.data.map(b=><section className="erp-panel erp-card" key={b.id}>
   <h2>{b.estado} · {dateTime.format(new Date(b.creado))}</h2>
   <p>Principal: <Link className="underline" href={"/sistema/cotizaciones/"+b.principal}>Ver cotización aprobada</Link> · revisión {b.revision}</p>
   <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Descripción</th><th>Cantidad</th><th>Total</th></tr></thead><tbody>{b.lineas.map(l=><tr key={l.orden}><td>{l.descripcion}</td><td>{l.cantidad} {l.unidad}</td><td>{sol.format(l.total)}</td></tr>)}</tbody></table></div>
   <p>Base {sol.format(b.subtotal)} · IGV {sol.format(b.igv)} · Total {sol.format(b.total)}</p>
   <p>Vigencia propuesta {b.vigencia} días · {b.condiciones} · {b.garantia}</p>
   {b.vence&&<p>Vence {b.vence}</p>}
   {b.resuelta&&<p>Respuesta de {b.firmante} · {b.motivo} · líneas aprobadas: {b.aprobadas.join(', ')||'ninguna'} · total autorizado {sol.format(b.lineas.filter(l=>b.aprobadas.includes(l.orden)).reduce((s,l)=>s+l.total,0))}</p>}
   {(b.estado!=="borrador"||(!a.error&&alcance.success&&alcance.data.habilitado))&&<GestionAdicional b={b} orden={id.data} rol={profile.rol}/>}
   {b.estado==="enviada"&&<EnlaceCliente id={b.id} orden={id.data}/>}
  </section>)}
 </>;
}

import Link from "next/link";
import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {dateTime} from "@/lib/sistema/taller";
import {advance,startOrder,cancelOrder} from "../../actions";
export default async function Order({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string}>}){
 const {client,profile}=await requireAccess();const id=z.uuid().safeParse((await params).id);if(!id.success)notFound();
 const [r,items,materials,e,p]=await Promise.all([client.from("ordenes_trabajo").select("id,visita_id,placa,descripcion,creada,iniciada_en,finalizada,cancelada_en,motivo_cancelacion,garantia_dias,garantia_hasta,correlativo").eq("id",id.data).maybeSingle(),client.from("orden_trabajo_items").select("id,nombre,cantidad,unidad,material").eq("orden_id",id.data),client.from("materiales_orden").select("nombre,cantidad").eq("orden_id",id.data),client.rpc("evidencias_orden_erp",{documento:id.data}),searchParams]);
 const o=r.data;if(!o)notFound();
 const writable=["admin","mecanico","vendedor"].includes(profile.rol);
 const files=await Promise.all(((e.data??[]) as {id:string;clase:string;objeto:string}[]).map(async x=>({...x,url:(await client.storage.from("actas-privadas").createSignedUrl(x.objeto,300)).data?.signedUrl})));
 const visit=profile.rol==="mecanico"?null:await client.from("visitas").select("estado").eq("id",o.visita_id).maybeSingle();
 const active=!o.cancelada_en&&!o.finalizada;
 return <><Link className="underline" href={profile.rol==="mecanico"?"/sistema/taller":"/sistema/taller/visita/"+o.visita_id}>Volver al taller</Link><h1>Orden {o.correlativo??o.id}</h1>
 {p.error&&<p className="erp-notice" role="alert">{p.error==="stock"?"No se puede cancelar: la orden tiene movimientos de stock. Requiere conciliación manual.":p.error==="acta"?"Cierra el acta de ingreso antes de iniciar el trabajo.":"No se pudo completar la operación."}</p>}
 <section className="erp-panel erp-card"><p>Placa: {o.placa} · {dateTime.format(new Date(o.creada))}</p><p>{o.descripcion}</p><p>Estado: {o.cancelada_en?"Cancelada":o.finalizada?"Finalizada":o.iniciada_en?"En proceso":"Asignada, pendiente de inicio"}</p>{o.motivo_cancelacion&&<p>Motivo: {o.motivo_cancelacion}</p>}<h2>Actividades</h2>{items.data?.filter(i=>!i.material).map(i=><p key={i.id}>{i.nombre} · {i.cantidad} {i.unidad}</p>)}<h2>Materiales requeridos</h2>{materials.data?.map((m,i)=><p key={i}>{m.nombre} · {m.cantidad}</p>)}{(items.error||materials.error)&&<p role="alert">No se pudo consultar el detalle técnico.</p>}<p>Garantía: {o.garantia_dias} días {o.garantia_hasta??""}</p><a className="underline" href={"/sistema/documento/orden/"+o.visita_id}>Descargar PDF técnico</a>
 {active&&writable&&!o.iniciada_en&&<form className="mt-4" action={startOrder}><input type="hidden" name="id" value={o.id}/><button className="btn">Iniciar trabajo</button></form>}
 {active&&writable&&o.iniciada_en&&<form className="mt-4" action={advance}><input type="hidden" name="id" value={o.visita_id}/><input type="hidden" name="estado" value="listo"/><button className="btn">Marcar listo</button></form>}</section>
 <section className="erp-panel erp-card"><h2>Evidencias de esta orden</h2>{files.map(f=><p key={f.id}>{f.clase} · {f.url?<a className="underline" href={f.url} target="_blank" rel="noreferrer">Abrir evidencia (5 min)</a>:"No disponible"}</p>)}{e.error&&<p role="alert">No se pudieron consultar evidencias.</p>}{!e.error&&!files.length&&<p>Sin evidencias confirmadas.</p>}</section>
 {profile.rol==="admin"&&!o.cancelada_en&&["asignado","en_proceso","listo"].includes(visit?.data?.estado??"")&&<section className="erp-panel erp-card"><h2>Cancelar orden</h2><p>Solo si no tiene movimientos de stock. No se realizan reversiones automáticas.</p><form action={cancelOrder} className="erp-form erp-fields"><input type="hidden" name="id" value={o.id}/><label>Motivo<textarea name="motivo" required minLength={2} maxLength={500}/></label><button className="btn btn-outline">Cancelar orden</button></form></section>}</>;
}

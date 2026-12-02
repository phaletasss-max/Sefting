import Link from "next/link";
import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {dateTime} from "@/lib/sistema/taller";
import {advance} from "../../actions";
export default async function Order({params}:{params:Promise<{id:string}>}){
 const {client,profile}=await requireAccess();const id=z.uuid().safeParse((await params).id);if(!id.success)notFound();
 const [r,items,materials]=await Promise.all([client.from("ordenes_trabajo").select("id,visita_id,placa,descripcion,creada,finalizada,garantia_dias,garantia_hasta,correlativo").eq("id",id.data).maybeSingle(),client.from("orden_trabajo_items").select("id,nombre,cantidad,unidad,material").eq("orden_id",id.data),client.from("materiales_orden").select("nombre,cantidad").eq("orden_id",id.data)]);
 const o=r.data;if(!o)notFound();
 return <><Link className="underline" href={profile.rol==="mecanico"?"/sistema/taller":"/sistema/taller/visita/"+o.visita_id}>Volver al taller</Link><h1>Orden {o.correlativo??o.id}</h1><section className="erp-panel erp-card"><p>Placa: {o.placa} · {dateTime.format(new Date(o.creada))}</p><p>{o.descripcion}</p><h2>Actividades</h2>{items.data?.filter(i=>!i.material).map(i=><p key={i.id}>{i.nombre} · {i.cantidad} {i.unidad}</p>)}<h2>Materiales requeridos</h2>{materials.data?.map((m,i)=><p key={i}>{m.nombre} · {m.cantidad}</p>)}{(items.error||materials.error)&&<p role="alert">No se pudo consultar el detalle técnico.</p>}<p>Garantía: {o.garantia_dias} días {o.garantia_hasta??""}</p><a className="underline" href={"/sistema/documento/orden/"+o.visita_id}>Descargar PDF técnico</a>{!o.finalizada&&["admin","mecanico","vendedor"].includes(profile.rol)&&<form className="mt-4" action={advance}><input type="hidden" name="id" value={o.visita_id}/><input type="hidden" name="estado" value="listo"/><button className="btn">Marcar listo</button></form>}{o.finalizada&&<p>Trabajo finalizado.</p>}</section></>;
}

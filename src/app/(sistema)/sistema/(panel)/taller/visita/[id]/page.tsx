import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, labels, sol } from "@/lib/sistema/taller";
import { advance } from "../../actions";
export default async function Visit({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string}>}) {
 const {client,profile}=await requireAccess();
 const id=z.uuid().safeParse((await params).id);
 if(!id.success||profile.rol==="mecanico")notFound();
 const expiry=await client.rpc("actualizar_vencimientos_erp",{p_visita:id.data});
 if(expiry.error)throw new Error("No se pudo actualizar la vigencia de cotizaciones");
 const [result,acts,quotes,order,p]=await Promise.all([
 client.from("visitas").select("*").eq("id",id.data).maybeSingle(),
 client.from("actas").select("id,tipo,kilometraje,combustible,observaciones,registrada").eq("visita_id",id.data).order("registrada"),
 client.from("cotizaciones").select("id,descripcion,subtotal,igv,total,estado,revision,correlativo").eq("visita_id",id.data).order("revision",{ascending:false}),
 client.from("ordenes_trabajo").select("id,descripcion,garantia_hasta,correlativo").eq("visita_id",id.data).maybeSingle(),
 searchParams]);
 if(!result.data)notFound();
 const v=result.data;const state=v.estado as keyof typeof labels;const latest=quotes.data?.[0];
 const writable=["admin","vendedor"].includes(profile.rol);
 return <><Link href={"/sistema/taller/vehiculo/"+v.vehiculo_id} className="underline">Volver al vehículo</Link><h1>Visita · {labels[state]}</h1><p>{dateTime.format(new Date(v.ingreso))}</p>
 {(p.error||acts.error||quotes.error||order.error)&&<p className="erp-notice" role="alert">No se pudo completar o consultar la operación.</p>}
 {acts.data?.map(a=><section className="erp-panel erp-card" key={a.id}><h2>Acta de {a.tipo}</h2><p>{dateTime.format(new Date(a.registrada))} · {a.kilometraje} km</p><p>{a.observaciones}</p><Link className="underline" href={"/sistema/actas/"+a.id}>Ver acta y evidencias</Link><a className="underline ml-3" href={"/sistema/documento/"+a.tipo+"/"+v.id}>PDF</a></section>)}
 <section className="erp-panel erp-card"><h2>Cotizaciones</h2>{quotes.data?.map(q=><p key={q.id}><Link className="underline" href={"/sistema/cotizaciones/"+q.id}>{q.correlativo??"Borrador"} · R{q.revision}</Link> · {q.estado} · {sol.format(Number(q.total))}</p>)}
 {writable&&["ingresado","cotizado","aprobado"].includes(state)&&(!latest?<Link className="btn" href={"/sistema/cotizaciones/nueva?visita="+v.id}>Crear cotización</Link>:<Link className="btn" href={"/sistema/cotizaciones/"+latest.id}>Continuar última revisión</Link>)}</section>
 {order.data&&<section className="erp-panel erp-card"><h2>Orden {order.data.correlativo}</h2><p>{order.data.descripcion}</p><Link className="underline" href={"/sistema/taller/orden/"+order.data.id}>Detalle técnico</Link></section>}
 {writable&&["en_proceso","listo"].includes(state)&&<section className="erp-panel erp-card"><form action={advance} className="erp-form erp-fields"><input type="hidden" name="id" value={v.id}/><input type="hidden" name="estado" value={state==="en_proceso"?"listo":"entregado"}/>{state==="listo"&&<><label>Kilometraje de salida<input name="kilometraje" type="number" required min={v.kilometraje} defaultValue={v.kilometraje}/></label><label>Observaciones<textarea name="observaciones" maxLength={2000}/></label></>}<button className="btn">{state==="en_proceso"?"Marcar listo":"Generar acta de salida"}</button></form></section>}
 </>;
}

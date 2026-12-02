import Link from "next/link";
import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {sol,dateTime} from "@/lib/sistema/taller";
import {changeQuote,convertQuote,annulQuote} from "../actions";
export default async function QuoteDetail({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string}>}){
 const {client,profile}=await requireAccess();const id=z.uuid().safeParse((await params).id);
 if(!id.success||profile.rol==="mecanico")notFound();
 const expiry=await client.rpc("actualizar_vencimientos_erp",{p_documento:id.data});
 if(expiry.error)throw new Error("No se pudo actualizar la vigencia de cotizaciones");
 const [q,items,history,order]=await Promise.all([client.from("cotizaciones").select("*").eq("id",id.data).maybeSingle(),client.from("cotizacion_items").select("*").eq("cotizacion_id",id.data),client.from("cotizacion_historial").select("id,estado_nuevo,fecha,motivo").eq("cotizacion_id",id.data).order("fecha"),client.from("ordenes_trabajo").select("id").eq("cotizacion_id",id.data).maybeSingle()]);
 const doc=q.data;if(!doc)notFound();
 const annul=await client.from("cotizacion_anulaciones").select("motivo").eq("cotizacion_id",doc.id).maybeSingle();
 const annulled=Boolean(annul.data);
 const writer=["admin","vendedor"].includes(profile.rol);
 const workers=writer&&doc.estado==="aprobada"&&!order.data?await client.rpc("mecanicos_taller"):null;
 const latest=await client.from("cotizaciones").select("id").eq("visita_id",doc.visita_id).order("revision",{ascending:false}).limit(1).maybeSingle();
 const canRevise=writer&&latest.data?.id===doc.id&&!order.data&&doc.estado!=="borrador";
 const action=(accion:string,label:string)=><form action={changeQuote} key={accion}><input type="hidden" name="id" value={doc.id}/><input type="hidden" name="accion" value={accion}/>{accion==="rechazar"&&<label>Motivo<input name="motivo" required minLength={2} maxLength={500}/></label>}<button className="btn btn-outline">{label}</button></form>;
 return <><Link href="/sistema/cotizaciones">Volver</Link><h1>{doc.correlativo??"Borrador"} · revisión {doc.revision}</h1><p>{annulled?"anulada":doc.estado} · Vigencia {doc.vigente_hasta}</p>
 {(await searchParams).error&&<p className="erp-notice" role="alert">No se pudo completar la acción. Revisa estado, vigencia, permisos y autorización de descuentos.</p>}
 <section className="erp-panel erp-card"><p>{doc.descripcion}</p><p>Precios de catálogo: {doc.precio_incluye_igv?"incluyen IGV":"sin IGV"}</p><div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Concepto</th><th>Cantidad</th><th>Precio</th><th>Desc. %</th><th>IGV</th><th>Total</th></tr></thead><tbody>{items.data?.map(r=><tr key={r.id}><td>{r.nombre}</td><td>{r.cantidad}</td><td>{sol.format(Number(r.precio_unitario))}</td><td>{r.descuento_pct}</td><td>{sol.format(Number(r.igv))}</td><td>{sol.format(Number(r.total))}</td></tr>)}</tbody></table></div>{doc.heredada&&<p>Documento histórico sin líneas originales disponibles.</p>}<p>Descuento {sol.format(Number(doc.descuento_total))} · Subtotal {sol.format(Number(doc.subtotal))} · IGV ({doc.tasa_igv}%) {sol.format(Number(doc.igv))}</p><p className="font-semibold">Total {sol.format(Number(doc.total))}</p>
 <a className="underline" href={"/sistema/documento/cotizacion/"+doc.id}>Descargar PDF</a></section>
 {writer&&!annulled&&<section className="erp-panel erp-card flex gap-3 flex-wrap">{doc.estado==="borrador"&&<><Link className="btn" href={"/sistema/cotizaciones/"+doc.id+"/editar"}>Editar</Link>{doc.requiere_admin&&!doc.descuento_autorizado_por&&<p>Descuento pendiente de aprobación administrativa.</p>}{profile.rol==="admin"&&action("autorizar_descuento","Autorizar descuento")}{action("enviar","Marcar enviada")}</>}{doc.estado==="enviada"&&<>{action("aprobar","Registrar aceptación del cliente")}{action("rechazar","Registrar rechazo")}</>}{["enviada","borrador"].includes(doc.estado)&&action("vencer","Marcar vencida")}{canRevise&&<Link className="btn btn-outline" href={"/sistema/cotizaciones/nueva?"+new URLSearchParams({visita:doc.visita_id,padre:doc.id})}>Crear nueva revisión</Link>}</section>}
 {annulled&&<section className="erp-panel erp-card"><p>Documento anulado: {annul.data?.motivo}</p>{canRevise&&<Link className="btn" href={"/sistema/cotizaciones/nueva?"+new URLSearchParams({visita:doc.visita_id,padre:doc.id})}>Nueva revisión</Link>}</section>}
 {profile.rol==="admin"&&!annulled&&!order.data&&["enviada","aprobada"].includes(doc.estado)&&<form className="erp-panel erp-card erp-form" action={annulQuote}><input type="hidden" name="id" value={doc.id}/><label>Motivo de anulación<input name="motivo" minLength={2} maxLength={500} required/></label><button className="btn btn-outline">Anular documento</button></form>}
 {order.data?<Link className="btn" href={"/sistema/taller/orden/"+order.data.id}>Abrir orden de trabajo</Link>:writer&&!annulled&&doc.estado==="aprobada"&&<section className="erp-panel erp-card"><h2>Convertir en orden</h2><form action={convertQuote} className="erp-form erp-fields"><input type="hidden" name="id" value={doc.id}/><label>Mecánico<select name="mecanico" required><option value="">Seleccionar</option>{workers?.data?.map((w:{id:string;nombre:string})=><option key={w.id} value={w.id}>{w.nombre}</option>)}</select></label><label>Instrucciones técnicas<textarea name="instrucciones" required minLength={2} maxLength={1000}/></label><label>Garantía en días<input name="garantia" type="number" min="0" max="3650" required defaultValue={0}/></label><button className="btn">Generar orden</button></form></section>}
 <section className="erp-panel erp-card"><h2>Historial</h2>{history.data?.map(h=><p key={h.id}>{dateTime.format(new Date(h.fecha))} · {h.estado_nuevo} · {h.motivo}</p>)}</section></>;
}

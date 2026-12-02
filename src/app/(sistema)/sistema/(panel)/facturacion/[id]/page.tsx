import Link from "next/link";
import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {sol,dateTime} from "@/lib/sistema/taller";
import {discard} from "../actions";
export default async function Preparation({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string}>}){
 const {client,profile}=await requireAccess();if(profile.rol==="mecanico")notFound();
 const id=z.uuid().safeParse((await params).id);if(!id.success)notFound();
 const [r,items,desc,p]=await Promise.all([client.from("preparaciones_cpe").select("*").eq("id",id.data).maybeSingle(),client.from("preparacion_cpe_items").select("*").eq("preparacion_id",id.data).order("id"),client.from("preparacion_cpe_descartes").select("motivo,fecha").eq("preparacion_id",id.data).maybeSingle(),searchParams]);
 const x=r.data;if(!x)notFound();
 return <><Link href="/sistema/facturacion">Volver a facturación</Link><h1>Preparación de {x.tipo==="01"?"factura":"boleta"}</h1><p className="erp-notice">DOCUMENTO INTERNO · NO EMITIDO · SIN VALIDEZ TRIBUTARIA</p>{p.error&&<p role="alert">No se pudo descartar.</p>}{(items.error||desc.error)&&<p role="alert">No se pudo consultar todos los datos.</p>}
 <section className="erp-panel erp-card"><p>Estado: {x.estado}</p><p>Referencia interna: {x.id}</p><p>Preparado: {dateTime.format(new Date(x.fecha))}</p><p>Emisor: {x.emisor_nombre} · RUC {x.emisor_ruc}</p><p>{x.emisor_direccion}</p><p>Receptor: {x.receptor_nombre} · {x.receptor_tipo==="6"?"RUC":"DNI"} {x.receptor_documento}</p><p>Forma de pago prevista: {x.forma_pago}{x.forma_pago==="credito"?" · Pendiente "+sol.format(Number(x.saldo_pendiente))+" · vence "+x.vencimiento:""}</p><Link href={"/sistema/taller/orden/"+x.orden_id}>Orden relacionada</Link>
 <div className="erp-table-wrap"><table className="erp-table"><thead><tr>{["Concepto","Cantidad","Precio de catálogo","Descuento","Base","IGV","Total"].map(t=><th key={t}>{t}</th>)}</tr></thead><tbody>{items.data?.map(i=><tr key={i.id}><td>{i.nombre}</td><td>{i.cantidad} {i.unidad}</td><td>{sol.format(Number(i.precio_unitario))}</td><td>{sol.format(Number(i.descuento))}</td><td>{sol.format(Number(i.subtotal))}</td><td>{sol.format(Number(i.igv))}</td><td>{sol.format(Number(i.total))}</td></tr>)}</tbody></table></div><p>Precio de catálogo {x.precio_incluye_igv?"incluye":"no incluye"} IGV. Subtotal: {sol.format(Number(x.subtotal))} · IGV: {sol.format(Number(x.igv))}</p><h2>Total: {sol.format(Number(x.total))}</h2>
 {desc.data&&<p>Descarte: {desc.data.motivo}</p>}</section>
 {profile.rol==="admin"&&x.estado==="preparado"&&<section className="erp-panel erp-card"><h2>Descartar preparación interna</h2><p>No es una anulación tributaria. Conserva los datos y permite preparar otra versión.</p><form action={discard} className="erp-form erp-fields"><input type="hidden" name="id" value={x.id}/><label>Motivo<textarea name="motivo" required minLength={2} maxLength={500}/></label><button className="btn btn-outline">Descartar</button></form></section>}</>;
}

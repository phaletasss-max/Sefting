import { z } from "zod";
import { readFile } from "node:fs/promises";
import { requireAccess } from "@/lib/sistema/auth";
import { documentPdf } from "@/lib/sistema/pdf";
import { dateTime, sol } from "@/lib/sistema/taller";
const path=z.object({id:z.uuid(),tipo:z.enum(["ingreso","salida","cotizacion","orden"])});
export async function GET(_request:Request,{params}:{params:Promise<{tipo:string;id:string}>}){
 const parsed=path.safeParse(await params);if(!parsed.success)return new Response(null,{status:404});
 const {client,profile}=await requireAccess();const {tipo,id}=parsed.data;
 if(profile.rol==="mecanico"&&tipo!=="orden")return new Response(null,{status:404});
 let lines:string[],title:string,reference=id;
 if(tipo==="orden"){
  const {data:o}=await client.from("ordenes_trabajo").select("id,placa,descripcion,creada,garantia_dias,garantia_hasta,correlativo").eq("visita_id",id).maybeSingle();
  if(!o)return new Response(null,{status:404});
  const items=await client.from("orden_trabajo_items").select("nombre,cantidad,unidad,material").eq("orden_id",o.id);
  if(items.error)return new Response(null,{status:500});
  title="Orden de trabajo";reference=o.correlativo??o.id;
  lines=[`Placa: ${o.placa}`,`Fecha: ${dateTime.format(new Date(o.creada))}`,o.descripcion,...(items.data??[]).map(i=>`${i.material?"Material":"Actividad"}: ${i.nombre} · ${i.cantidad} ${i.unidad}`)];
  if(o.garantia_dias)lines.push(`Garantía: ${o.garantia_dias} días`);
  if(o.garantia_hasta)lines.push(`Vigencia hasta: ${o.garantia_hasta}`);
 }else if(tipo==="cotizacion"){
  const expiration=await client.rpc("actualizar_vencimientos_erp",{p_documento:id});
  if(expiration.error)return new Response(null,{status:500});
  const fields="id,descripcion,creada,subtotal,igv,total,tasa_igv,precio_incluye_igv,descuento_total,correlativo,revision,estado,vigente_hasta,cliente_id,vehiculo_id";
  let q=await client.from("cotizaciones").select(fields).eq("id",id).maybeSingle();
  if(!q.data&&!q.error){
   const byVisit=await client.rpc("actualizar_vencimientos_erp",{p_visita:id});if(byVisit.error)return new Response(null,{status:500});
   q=await client.from("cotizaciones").select(fields).eq("visita_id",id).order("revision",{ascending:false}).limit(1).maybeSingle();
  }
  const o=q.data;if(!o)return new Response(null,{status:404});
  const [items,owner,vehicle]=await Promise.all([client.from("cotizacion_items").select("nombre,cantidad,unidad,precio_unitario,descuento_pct,igv,total").eq("cotizacion_id",o.id),client.from("clientes").select("nombre,documento").eq("id",o.cliente_id).maybeSingle(),client.from("vehiculos").select("placa,marca,modelo").eq("id",o.vehiculo_id).maybeSingle()]);
  if(items.error||owner.error||vehicle.error)return new Response(null,{status:500});
  title="Cotización";reference=o.correlativo??o.id;
  lines=[`Estado: ${o.estado} · revisión ${o.revision}`,`Vigente hasta: ${o.vigente_hasta??"Sin fecha"}`,dateTime.format(new Date(o.creada)),`Cliente: ${owner.data?.nombre??""} · ${owner.data?.documento??""}`,`Vehículo: ${vehicle.data?.placa??""} · ${vehicle.data?.marca??""} ${vehicle.data?.modelo??""}`,o.descripcion, o.precio_incluye_igv?"Precios de catálogo con IGV":"Precios de catálogo sin IGV",
  ...(items.data??[]).map(i=>`${i.nombre} · ${i.cantidad} ${i.unidad} × ${sol.format(Number(i.precio_unitario))} · Desc. ${i.descuento_pct}% · IGV ${sol.format(Number(i.igv))} · Total ${sol.format(Number(i.total))}`),
  `Descuentos: ${sol.format(Number(o.descuento_total))}`,`Subtotal: ${sol.format(Number(o.subtotal))}`,`IGV (${o.tasa_igv}%): ${sol.format(Number(o.igv))}`,`Total: ${sol.format(Number(o.total))}`];
  const annul=await client.from("cotizacion_anulaciones").select("motivo").eq("cotizacion_id",o.id).maybeSingle();
  if(annul.error)return new Response(null,{status:500});
  if(annul.data)lines.unshift("ANULADA · "+annul.data.motivo);
  if(o.estado==="borrador")lines.unshift("BORRADOR · Documento no emitido");
 }else{
  const {data:a}=await client.from("actas").select("id,registrada,kilometraje,combustible,observaciones,vehiculo_id,cliente_id,correlativo,checklist,condicion,firmante,conformidad,cerrada_en,orden_id").eq("visita_id",id).eq("tipo",tipo).maybeSingle();
  if(!a)return new Response(null,{status:404});
  title="Acta de "+tipo;reference=a.correlativo??a.id;lines=[dateTime.format(new Date(a.registrada)),`Kilometraje: ${a.kilometraje} km`];
  const [v,c]=await Promise.all([client.from("vehiculos").select("placa,marca,modelo").eq("id",a.vehiculo_id).maybeSingle(),client.from("clientes").select("nombre,documento").eq("id",a.cliente_id).maybeSingle()]);
  if(v.error||c.error)return new Response(null,{status:500});
  if(v.data)lines.push(`Vehículo: ${v.data.placa} · ${v.data.marca} ${v.data.modelo}`);
  if(c.data)lines.push(`Propietario: ${c.data.nombre} · ${c.data.documento??""}`);
  if(a.combustible)lines.push("Combustible: "+a.combustible);if(a.observaciones)lines.push(a.observaciones);
  if(!a.cerrada_en)lines.unshift("BORRADOR · Acta no cerrada");
  for(const [k,v] of Object.entries(a.checklist??{}))lines.push(k+": "+String(v));
  if(a.condicion)lines.push("Condición: "+a.condicion);if(a.firmante)lines.push("Firmante: "+a.firmante);lines.push("Conformidad: "+(a.conformidad?"Sí":"No"));if(a.orden_id)lines.push("Orden vinculada: "+a.orden_id);
 }
 const logo=await readFile("public/media/favicon-sefting.png").catch(()=>undefined);
 const buffer=await documentPdf(title,[...lines,"Referencia interna: "+reference],logo);
 return new Response(Buffer.from(buffer),{headers:{"Content-Type":"application/pdf","Content-Disposition":`attachment; filename="${tipo}-${id.slice(0,8)}.pdf"`,"Cache-Control":"private, no-store"}});
}

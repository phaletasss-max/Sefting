import Link from "next/link";
import type {SupabaseClient} from "@supabase/supabase-js";
import {resumenAlertasFiscales} from "@/lib/sistema/cpe/alertas";
export async function AlertasFiscales({client,detalle=false}:{client:SupabaseClient;detalle?:boolean}){
 const columnas="id,venta_id,serie,numero,estado,ambiente,actualizada";
 const estados=["enviando","pendiente","incierto","rechazado"];
 const [a,b]=await Promise.all([
  client.from("cpe_ventas_erp").select(columnas,{count:"exact"}).in("estado",estados).order("actualizada",{ascending:false}).limit(50),
  client.from("notas_credito_erp").select(columnas,{count:"exact"}).in("estado",estados).order("actualizada",{ascending:false}).limit(50),
 ]);
 const filas=resumenAlertasFiscales(a.data,b.data);
 if(a.error||b.error||!filas||a.count===null||b.count===null)return <section className="erp-panel erp-card"><h2>Alertas fiscales</h2><p role="alert">No fue posible comprobar las incidencias fiscales.</p></section>;
 const total=a.count+b.count;
 return <section className="erp-panel erp-card">
   <h2>Alertas fiscales</h2>
   <p>{total===0?"No hay incidencias fiscales pendientes.":total+" comprobantes o notas requieren revisión (incluye pruebas y producción)."}</p>
   {total>0 && <>
     {total>filas.length && <p>Se muestran hasta 50 incidencias recientes por tipo de documento; total de todas las incidencias: {total}.</p>}
     <ul className="space-y-2">{filas.slice(0,detalle?100:5).map(x=><li key={x.tipo+x.id}>
       <Link href={`/sistema/ventas/${x.venta_id}#cpe`} className="underline">{x.tipo} {x.serie}-{x.numero}</Link>
       {" · "}{x.ambiente}{" · "}{x.estado==="rechazado"?"Rechazado: revisar, no reenviar":x.estado==="incierto"?"Resultado incierto":x.estado}
     </li>)}</ul>
     {!detalle && <Link href="/sistema/facturacion/sunat" className="underline">Revisar incidencias fiscales</Link>}
   </>}
 </section>;
}

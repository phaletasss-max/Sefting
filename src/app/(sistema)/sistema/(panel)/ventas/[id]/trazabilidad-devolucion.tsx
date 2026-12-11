import type {SupabaseClient} from "@supabase/supabase-js";
import {trazabilidadTaller} from "@/lib/sistema/trazabilidad-devolucion-taller";
export async function TrazabilidadDevolucionTaller({client,venta}:{client:SupabaseClient;venta:string}){
 const q=await client.rpc("trazabilidad_devolucion_taller_erp",{p_venta:venta});
 const r=trazabilidadTaller.safeParse(q.data);
 return <section className="erp-panel erp-card">
 <h2>Conciliación física de devolución de taller</h2>
 <p className="erp-muted">Diagnóstico de solo lectura. No autoriza devolución, reembolso ni modificación de la OT. Se requiere aprobación del flujo comercial y contable.</p>
 {q.error||!r.success||r.data.venta!==venta?<p role="alert">No se pudo verificar la trazabilidad.</p>:r.data.estado!=="revisada"?<p>Sin cierre consolidado verificable, venta anulada o límite de revisión superado. Requiere revisión manual.</p>:<>
 <ul className="space-y-2">{r.data.lineas.map(l=><li key={l.id}>
 <details><summary>{l.descripcion} · {l.cantidad} · {l.estado==="conciliado"?"Consumo conciliado":l.estado==="sin_stock"?"Servicio sin reposición":"No conciliado"}</summary>
 {l.tipo==="repuesto"&&<><p>Consumo neto: {l.consumo_neto}.</p>
 {l.origenes.map(o=><p key={o.consumo} className="break-all">{o.almacen} · salida {o.cantidad} · retorno previo {o.devuelta} · neto {o.neta} · {o.verificado?"Origen verificado":"Origen no verificable"} · movimiento {o.movimiento}</p>)}</>}
 </details></li>)}</ul>
 <p>El estado «conciliado» identifica el origen físico; no acredita que el repuesto haya sido devuelto ni que proceda un reembolso.</p>
 </>}
 </section>;
}

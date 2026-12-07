import type {AlcanceConsolidado} from "@/lib/sistema/adicional-ot";
import {sol} from "@/lib/sistema/taller";

export function ResumenAlcance({datos:d}:{datos:AlcanceConsolidado}){
 return <section className="erp-panel erp-card">
  <h2>Alcance comercial autorizado</h2>
  {!d.habilitado&&<p role="status" className="erp-notice">El envío de adicionales está deshabilitado hasta validar la conversión consolidada. Puedes preparar borradores.</p>}
  <p>Base {sol.format(d.subtotal)} · IGV {sol.format(d.igv)} · Total autorizado {sol.format(d.total)}</p>
  <p>Este total no acredita ejecución de los trabajos ni genera una venta. Pendientes de respuesta: {d.pendientes}. Adicionales obsoletos: {d.obsoletos}.</p>
  <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Origen</th><th>Línea</th><th>Cantidad</th><th>Importe</th><th>Autorización</th></tr></thead>
   <tbody>{d.lineas.map(l=><tr key={l.clave}><td>{l.origen}</td><td>{l.descripcion}</td><td>{l.cantidad} {l.unidad}</td><td>{sol.format(l.total)}</td><td>{l.autorizada?"Autorizada":"Excluida"}</td></tr>)}</tbody></table></div>
  <h3>Conciliación de repuestos</h3>
  <p className="erp-muted">Comparación por producto y unidad, no atribución automática a líneas.</p>
  {d.consumos.length===0?<p>Sin repuestos para conciliar.</p>:<div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Producto</th><th>Autorizado</th><th>Consumido neto</th><th>Diferencia</th></tr></thead>
   <tbody>{d.consumos.map(c=><tr key={JSON.stringify([c.producto_id,c.unidad])}><td>{c.producto_id} · {c.unidad}</td><td>{c.autorizada}</td><td>{c.consumida}</td><td>{Number((c.consumida-c.autorizada).toFixed(3))}</td></tr>)}</tbody></table></div>}
 </section>;
}

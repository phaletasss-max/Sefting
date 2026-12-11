"use client";
import { useActionState } from "react";
import { guardarSolicitud } from "./actions";
import { sol } from "@/lib/sistema/taller";
import type { ContextoSolicitud } from "@/lib/sistema/solicitud-devolucion";
export function FormularioSolicitud({contexto,solicitud}:{contexto:ContextoSolicitud;solicitud:string}){
  const [estado,action,pending]=useActionState(guardarSolicitud,{error:"",propuesta:null});
  const p=estado.propuesta;
  if(p)return <section className="erp-panel erp-card">
    <h2>Propuesta guardada</h2>
    <p>Referencia {p.id}</p>
    <p>Importe {sol.format(p.total/100)} · Reducción de deuda {sol.format(p.reduccion_deuda/100)} · Reembolso previsto {sol.format(p.reembolso/100)}</p>
    <p>Saldo previsto {sol.format(p.saldo_nuevo/100)}.</p>
    {p.requiere_revision_fiscal&&<p>Requiere revisión del comprobante y nota de crédito.</p>}
    <p role="status">Solo propuesta: no se ha devuelto dinero ni repuesto stock.</p>
    <a className="underline" href={"/sistema/ventas/"+contexto.id+"/devolucion-parcial"}>Consultar historial o crear otra propuesta</a>
  </section>;
  return <form action={action} className="erp-form">
    <input name="id" type="hidden" value={solicitud}/>
    <input name="venta" type="hidden" value={contexto.id}/>
    {contexto.lineas.filter(l=>l.cantidad>l.devuelta).map(l=><fieldset key={l.id} className="space-y-2">
      <legend>{l.descripcion} · {l.almacen} · {(l.cantidad-l.devuelta)/1000} unidades pendientes de devolución · importe original de la línea: {sol.format((l.base+l.igv)/100)}</legend>
      <input type="hidden" name="linea" value={l.id}/>
      <label>Cantidad solicitada <input name="cantidad" type="number" min={0} max={(l.cantidad-l.devuelta)/1000} step="0.001" required defaultValue="0"/></label>
      {contexto.taller&&l.tipo==="repuesto"&&l.origenes&&<label>Origen del consumo (elige el repuesto físicamente identificado; una propuesta por origen)
        <select name={"origen_"+l.id} defaultValue={l.origenes.length===1?l.origenes[0].id:""}>
          <option value="">Seleccionar origen</option>
          {l.origenes.filter(o=>o.disponible>0).map(o=><option key={o.id} value={o.id}>{o.almacen} · disponible {o.disponible/1000} · movimiento {o.id}</option>)}
        </select></label>}
      {l.tipo!=="servicio"&&<label><input type="checkbox" name={"stock_"+l.id} value="si"/> Solicitar reposición física (pendiente de verificar)</label>}
    </fieldset>)}
    <label>Motivo <textarea name="motivo" required minLength={3} maxLength={240}/></label>
    <button className="btn" disabled={pending}>{pending?"Guardando…":"Guardar propuesta preliminar"}</button>
    {estado.error&&<p role="alert">{estado.error}</p>}
  </form>;
}

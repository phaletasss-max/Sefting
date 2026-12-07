"use client";
import {useActionState} from "react";
import {gestionarEnlace} from "./actions";
export function EnlaceCliente({id,orden}:{id:string;orden:string}){
 const [r,action,pending]=useActionState(gestionarEnlace,{error:""});
 return <section className="erp-panel erp-card"><h3>Enlace de aprobación del cliente</h3>
 <p>Válido hasta 24 horas. Generar otro revoca el anterior. Comparte únicamente con el destinatario; quien posea el enlace podrá responder.</p>
 <form action={action} className="erp-form">
  <input type="hidden" name="id" value={id}/><input type="hidden" name="orden" value={orden}/>
  <button className="btn" name="accion" value="emitir" disabled={pending}>Generar enlace</button>
  <button className="btn btn-outline" name="accion" value="revocar" disabled={pending}>Revocar enlace</button>
 </form>
 {r.error&&<p role="alert">{r.error}</p>}
 {r.enlace&&<label>Enlace mostrado una sola vez<input value={r.enlace} readOnly onFocus={e=>e.target.select()}/></label>}
 </section>;
}

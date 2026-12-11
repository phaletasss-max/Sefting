"use client";
import {useActionState} from "react";
import {enviarCorreoCotizacion} from "./correo-actions";
export function CorreoCotizacion({id,correo,estado}:{id:string;correo:string|null;estado:string|null}){
 const [r,action,pending]=useActionState(enviarCorreoCotizacion,{mensaje:""});
 return <section className="erp-panel erp-card">
 <h2>Enviar cotización por correo</h2>
 <p className="erp-muted">Adjunta el PDF de esta versión al correo registrado. Solo administración. Un intento por versión; aceptación del proveedor no significa entrega.</p>
 {estado?<p role="status">Estado: {estado==="aceptado"?"Aceptado por proveedor, entrega no confirmada":estado==="incierto"?"Incierto, revisar proveedor":"Reservado, revisar proveedor si no se resuelve"}</p>:!correo?<p>El cliente no tiene correo válido registrado.</p>:<form action={action} className="erp-form">
 <input type="hidden" name="id" value={id}/><input type="hidden" name="correo" value={correo}/>
 <p>Destinatario: <strong>{correo}</strong></p>
 <label><input type="checkbox" name="confirmacion" value="1" required disabled={pending}/> Confirmo que este correo corresponde al cliente y autorizo el envío del PDF.</label>
 <button className="btn" disabled={pending||!!r.mensaje}>{pending?"Enviando…":"Enviar PDF por correo"}</button></form>}
 {r.mensaje&&<p role="status">{r.mensaje}</p>}
 </section>;
}

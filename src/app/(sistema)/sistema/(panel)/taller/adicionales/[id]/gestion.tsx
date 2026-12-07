"use client";
import {useActionState} from "react";
import {gestionarAdicional} from "./actions";
import type {AdicionalOT} from "@/lib/sistema/adicional-ot";
import {sol} from "@/lib/sistema/taller";
export function GestionAdicional({b,orden,rol}:{b:AdicionalOT;orden:string;rol:string}){
 const [r,action,pending]=useActionState(gestionarAdicional,{error:""});
 if(b.estado==="borrador"&&rol!=="admin"||!["borrador","enviada"].includes(b.estado))return null;
 return <form action={action} className="erp-form">
  <input type="hidden" name="id" value={b.id}/><input type="hidden" name="orden" value={orden}/>
  {b.estado==="enviada"&&<>
   <p>Registro de respuesta documentada por el operador, no firma electrónica del cliente.</p>
   <label>Nombre de quien respondió <input name="nombre" required minLength={3} maxLength={120}/></label>
   <fieldset><legend>Líneas que autorizó el cliente</legend>{b.lineas.map(l=><label key={l.orden}><input type="checkbox" name="linea" value={l.orden}/> {l.descripcion} · {sol.format(l.total)}</label>)}</fieldset>
  </>}
  <label>{b.estado==="borrador"?"Motivo de revisión comercial":"Evidencia o referencia de la respuesta"} <textarea name="motivo" required minLength={3} maxLength={240}/></label>
  {b.estado==="borrador"?<button name="accion" value="enviar" disabled={pending} className="btn">Revisar y enviar a aprobación</button>:<>
   <button name="accion" value="aprobar" disabled={pending} className="btn">Registrar aprobación de líneas</button>
   <button name="accion" value="rechazar" disabled={pending} className="btn btn-outline">Registrar rechazo</button>
  </>}
  {r.error&&<p role="alert">{r.error}</p>}
 </form>;
}

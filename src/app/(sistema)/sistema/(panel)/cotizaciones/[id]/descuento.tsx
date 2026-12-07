"use client";
import { useActionState } from "react";
import { gestionarDescuento } from "./actions";
import type { EstadoDescuento } from "@/lib/sistema/descuento-cotizacion";
import { sol } from "@/lib/sistema/taller";
export function DescuentoCotizacion({id,estado,rol}:{id:string;estado:EstadoDescuento;rol:string}){
 const [r,action,pending]=useActionState(gestionarDescuento,{error:""});
 const solicitar=estado.requiere&&estado.estado==="sin_solicitud"&&["admin","vendedor"].includes(rol);
 const resolver=estado.estado==="pendiente"&&rol==="admin"&&estado.autorizacion_id;
 return <section className="erp-panel erp-card">
  <h2>Autorización comercial de descuento</h2>
  <p>Tope {estado.tope}% · Descuento {sol.format(estado.descuento)} ({estado.porcentaje}%) · Mayor descuento de línea {estado.max_linea}%.</p>
  <p>{estado.requiere?"Requiere autorización":"Dentro del límite"} · {estado.estado.replaceAll("_"," ")}{estado.motivo&&" · "+estado.motivo}</p>
  {estado.estado==="obsoleta"||estado.estado==="rechazada"?<p>Revisa y guarda una nueva revisión del borrador antes de volver a solicitar.</p>:null}
  {(solicitar||resolver)&&<form action={action} className="erp-form">
    <input type="hidden" name="id" value={id}/>
    {resolver&&<input type="hidden" name="autorizacion" value={estado.autorizacion_id!}/>}
    <label>Motivo <textarea name="motivo" required minLength={3} maxLength={240}/></label>
    {solicitar?<button name="accion" value="solicitar" className="btn" disabled={pending}>Solicitar autorización</button>:<>
      <button name="accion" value="aprobar" className="btn" disabled={pending}>Autorizar descuento</button>
      <button name="accion" value="rechazar" className="btn btn-outline" disabled={pending}>Rechazar descuento</button>
    </>}
    {r.error&&<p role="alert">{r.error}</p>}
  </form>}
 </section>;
}

"use client";
import {useActionState,useState} from "react";
import type {CotizacionPublica} from "@/lib/sistema/enlace-cliente";
import {responderCliente} from "./actions";
const sol=new Intl.NumberFormat("es-PE",{style:"currency",currency:"PEN"});
export function RespuestaCliente({token,datos}:{token:string;datos:CotizacionPublica}){
 const [seleccion,setSeleccion]=useState<number[]>([]);
 const [r,action,pending]=useActionState(responderCliente,{error:"",ok:false});
 if(r.ok)return <section role="status"><h2 className="font-bold text-xl">Respuesta registrada</h2><p>El taller ya dispone de tu decisión.</p></section>;
 return <form action={action} className="space-y-4">
  <input type="hidden" name="token" value={token}/>
  <p>Vencimiento: {new Intl.DateTimeFormat("es-PE",{dateStyle:"medium",timeStyle:"short",timeZone:"America/Lima"}).format(new Date(datos.vence))}</p>
  <fieldset className="space-y-3"><legend className="font-semibold">Selecciona los trabajos que autorizas</legend>
   {datos.lineas.map(l=><label key={l.orden} className="block rounded border p-4">
    <input type="checkbox" name="linea" value={l.orden} checked={seleccion.includes(l.orden)} disabled={pending} onChange={e=>setSeleccion(s=>e.target.checked?[...s,l.orden]:s.filter(x=>x!==l.orden))}/>
    {" "}{l.descripcion} · {l.cantidad} {l.unidad} · {sol.format(l.total)}
   </label>)}
  </fieldset>
  <p>Total cotizado: {sol.format(datos.total)}</p>
  <p className="font-semibold">Importe seleccionado: {sol.format(datos.lineas.filter(l=>seleccion.includes(l.orden)).reduce((s,l)=>s+Math.round(l.total*100),0)/100)}</p>
  <p>Condiciones: {datos.condiciones||"Sin condiciones adicionales"}</p><p>Garantía: {datos.garantia||"Consultar con el taller"}</p>
  <label className="block">Nombre de quien responde<input className="block w-full border rounded p-2" name="nombre" required minLength={3} maxLength={120}/></label>
  <label className="block"><input type="checkbox" name="confirmo" value="si" required/> Confirmo mi decisión. Se registrarán mi nombre, fecha, dirección IP y navegador para acreditar la respuesta.</label>
  <button className="btn" name="decision" value="aprobar" disabled={pending||seleccion.length===0}>Autorizar seleccionados</button>
  <button className="btn btn-outline" name="decision" value="rechazar" disabled={pending}>Rechazar cotización</button>
  {r.error&&<p role="alert">{r.error}</p>}
 </form>;
}

"use client";
import {useActionState,useState} from "react";
import type {AlcanceConsolidado} from "@/lib/sistema/adicional-ot";
import {convertirServicios} from "./actions";
import {sol} from "@/lib/sistema/taller";
import type {historialRevision} from "@/lib/sistema/revision-ejecucion";
import type {z} from "zod";
type Revision=z.infer<typeof historialRevision>["revisiones"][number];
export function CierreServicios({datos,solicitud,revision}:{datos:AlcanceConsolidado;solicitud:string;revision?:Revision}){
 const lineas=datos.lineas.filter(l=>l.autorizada);
 const [sel,setSel]=useState<Record<string,{estado:string;motivo:string}>>(()=>Object.fromEntries((revision?.lineas??[]).map(l=>[l.clave,{estado:l.estado,motivo:l.motivo??""}])));
 const [r,action,pending]=useActionState(convertirServicios,{error:""});
 const decisiones=lineas.map(l=>({clave:l.clave,estado:sel[l.clave]?.estado??"",motivo:sel[l.clave]?.motivo??""}));
 const completas=decisiones.every(d=>d.estado==="realizada"||d.estado==="diferida"&&d.motivo.trim().length>=3);
 const total=lineas.filter(l=>sel[l.clave]?.estado==="realizada").reduce((s,l)=>s+Math.round(l.total*100),0)/100;
 return <section className="erp-panel erp-card"><h2>Cierre comercial de servicios y repuestos</h2>
  <p>Solo importes exactos en soles. Confirma cada trabajo realizado; los repuestos deben conciliar exactamente con el consumo neto de la OT. No se habilita emisión fiscal ni reversión antigua.</p>
  {revision&&<p className="erp-notice">Se utilizará la última revisión registrada. Si cambia una decisión, guarda primero otra revisión.</p>}
  <form action={action} className="erp-form">
   <input type="hidden" name="id" value={solicitud}/><input type="hidden" name="orden" value={datos.orden}/><input type="hidden" name="decisiones" value={JSON.stringify(decisiones)}/>
   {lineas.map(l=><fieldset key={l.clave}><legend>{l.descripcion} · {sol.format(l.total)}</legend>
     <label>Resultado <select disabled={pending||!!revision} value={sel[l.clave]?.estado??""} onChange={e=>setSel(s=>({...s,[l.clave]:{estado:e.target.value,motivo:""}}))}><option value="">Por confirmar</option><option value="realizada">Realizada completa</option><option value="diferida">Diferida</option></select></label>
     {sel[l.clave]?.estado==="diferida"&&<label>Motivo <textarea maxLength={240} required value={sel[l.clave].motivo} onChange={e=>setSel(s=>({...s,[l.clave]:{...s[l.clave],motivo:e.target.value}}))} readOnly={pending||!!revision}/></label>}
   </fieldset>)}
   <p>Total previsto: {sol.format(total)}</p><button className="btn" disabled={pending||!completas||total<=0}>{pending?"Confirmando…":"Confirmar venta consolidada"}</button>
   {r.error&&<p role="alert">{r.error}</p>}
  </form>
 </section>;
}

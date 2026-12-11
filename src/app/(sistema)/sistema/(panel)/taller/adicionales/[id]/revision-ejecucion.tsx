"use client";
import {useActionState,useState} from "react";
import type {AlcanceConsolidado} from "@/lib/sistema/adicional-ot";
import {decisionesRevision} from "@/lib/sistema/revision-ejecucion";
import {sol} from "@/lib/sistema/taller";
import {guardarRevisionEjecucion} from "./actions";
export function RevisionEjecucion({datos,solicitud}:{datos:AlcanceConsolidado;solicitud:string}){
 const lineas=datos.lineas.filter(l=>l.autorizada);
 const [sel,setSel]=useState<Record<string,{estado:string;motivo:string}>>({});
 const [r,action,pending]=useActionState(guardarRevisionEjecucion,{error:""});
 const decisiones=lineas.map(l=>({clave:l.clave,estado:sel[l.clave]?.estado??"",motivo:sel[l.clave]?.motivo??""}));
 const validas=decisionesRevision.safeParse(decisiones).success;
 const total=lineas.filter(l=>sel[l.clave]?.estado==="realizada").reduce((s,l)=>s+Math.round(l.total*100),0)/100;
 return <section className="erp-panel erp-card">
 <h2>Revisión documentada de ejecución</h2><p className="erp-notice">Registro preliminar: conserva las decisiones y motivos, no genera una venta ni modifica el stock. El cierre comercial debe conciliar consumos, autorización y precios. No uses la conversión ordinaria para cobrar líneas diferidas.</p>
 <form action={action} className="erp-form">
 <input type="hidden" name="id" value={solicitud}/><input type="hidden" name="orden" value={datos.orden}/><input type="hidden" name="alcance" value={JSON.stringify(datos)}/><input type="hidden" name="decisiones" value={JSON.stringify(decisiones)}/>
 {lineas.map(l=><fieldset key={l.clave}><legend>{l.descripcion} · {l.cantidad} {l.unidad} · {sol.format(l.total)}</legend>
 <label>Resultado <select value={sel[l.clave]?.estado??""} disabled={pending} onChange={e=>setSel(s=>({...s,[l.clave]:{estado:e.target.value,motivo:""}}))}><option value="">Por confirmar</option><option value="realizada">Realizada completa</option><option value="diferida">Diferida</option></select></label>
 {sel[l.clave]?.estado==="diferida"&&<label>Motivo <textarea required maxLength={240} value={sel[l.clave].motivo} readOnly={pending} onChange={e=>setSel(s=>({...s,[l.clave]:{...s[l.clave],motivo:e.target.value}}))}/></label>}</fieldset>)}
 <p>Importe preliminar realizado: {sol.format(total)}</p>
 <button className="btn" disabled={!validas||pending}>{pending?"Registrando…":"Guardar revisión preliminar"}</button>
 {r.error&&<p role="alert">{r.error}</p>}
 </form></section>;
}

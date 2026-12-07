"use client";
import { useActionState, useState } from "react";
import { recibirParcial } from "./recepcion-parcial-actions";
import type { PendienteRecepcion } from "@/lib/sistema/recepcion-parcial";

export function FormularioRecepcionParcial({compra,solicitud,lineas}:{
  compra:string;solicitud:string;lineas:PendienteRecepcion[];
}) {
  const [id]=useState(solicitud);
  const [cantidades,setCantidades]=useState<Record<string,string>>({});
  const [referencia,setReferencia]=useState("");
  const [vence,setVence]=useState("");
  const [estado,action,pending]=useActionState(recibirParcial,{error:""});
  return <form action={action} className="erp-form">
    <input type="hidden" name="solicitud" value={id}/>
    <input type="hidden" name="compra" value={compra}/>
    <p className="erp-muted">Indica lo que llegó hoy. Deja en cero las líneas que no se reciben. CxP se reconoce al completar la orden.</p>
    {lineas.filter(l=>l.pendiente>0).map(l=><label key={l.id}>
      {l.nombre} · {l.almacen} · Pedido {l.pedida} · Recibido {l.recibida} · Pendiente {l.pendiente}
      <input type="hidden" name="linea" value={l.id}/>
      <input type="number" name="cantidad" min={0} max={l.pendiente} step="0.001" value={cantidades[l.id]??"0"} onChange={e=>setCantidades(old=>({...old,[l.id]:e.target.value}))} readOnly={pending} required/>
    </label>)}
    <label>Referencia de recepción <input name="referencia" maxLength={100} value={referencia} onChange={e=>setReferencia(e.target.value)} readOnly={pending}/></label>
    <label>Vencimiento (se usa al completar) <input name="vence" type="date" value={vence} onChange={e=>setVence(e.target.value)} readOnly={pending}/></label>
    <button className="btn" disabled={pending||!lineas.some(l=>l.pendiente>0)}>{pending?"Registrando…":"Confirmar cantidades recibidas"}</button>
    {estado.error&&<p role="alert" className="erp-notice">{estado.error}</p>}
  </form>;
}

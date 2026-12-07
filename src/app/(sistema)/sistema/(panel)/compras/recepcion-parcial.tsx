"use client";
import { useActionState, useState } from "react";
import { recibirParcial } from "./recepcion-parcial-actions";
import type { PendienteRecepcion } from "@/lib/sistema/recepcion-parcial";

export function FormularioRecepcionParcial({compra,solicitud,lineas}:{
  compra:string;solicitud:string;lineas:PendienteRecepcion[];
}) {
  const [id]=useState(solicitud);
  const [estado,action,pending]=useActionState(recibirParcial,{error:""});
  return <form action={action} className="erp-form">
    <input type="hidden" name="solicitud" value={id}/>
    <input type="hidden" name="compra" value={compra}/>
    <p className="erp-muted">Indica lo que llegó hoy. Deja en cero las líneas que no se reciben. CxP se reconoce al completar la orden.</p>
    {lineas.filter(l=>l.pendiente>0).map(l=><label key={l.id}>
      {l.nombre} · {l.almacen} · Pedido {l.pedida} · Recibido {l.recibida} · Pendiente {l.pendiente}
      <input type="hidden" name="linea" value={l.id}/>
      <input type="number" name="cantidad" min={0} max={l.pendiente} step="0.001" defaultValue="0" required/>
    </label>)}
    <label>Referencia de recepción <input name="referencia" maxLength={100}/></label>
    <label>Vencimiento (se usa al completar) <input name="vence" type="date"/></label>
    <button className="btn" disabled={pending||!lineas.some(l=>l.pendiente>0)}>{pending?"Registrando…":"Confirmar cantidades recibidas"}</button>
    {estado.error&&<p role="alert" className="erp-notice">{estado.error}</p>}
  </form>;
}

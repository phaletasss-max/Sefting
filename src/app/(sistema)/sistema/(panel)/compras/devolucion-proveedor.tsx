"use client";
import { useActionState,useState } from "react";
import { devolverProveedor } from "./devolucion-proveedor-actions";
import type { LineaDevolucion } from "@/lib/sistema/devolucion-proveedor";

export function FormularioDevolucionProveedor({compra,solicitud,lineas,parcial=false}:{compra:string;solicitud:string;lineas:LineaDevolucion[];parcial?:boolean}) {
  const [id]=useState(solicitud);
  const [cantidades,setCantidades]=useState<Record<string,string>>({});
  const [referencia,setReferencia]=useState("");
  const [motivo,setMotivo]=useState("");
  const [estado,action,pending]=useActionState(devolverProveedor,{error:""});
  const disponibles=lineas.filter(l=>l.maximo>0);
  return <form action={action} className="erp-form">
    <input type="hidden" name="solicitud" value={id}/>
    <input type="hidden" name="compra" value={compra}/>
    {parcial && <><input type="hidden" name="parcial" value="1"/><label><input type="checkbox" name="credito_sin_reposicion" value="1" required/> Confirmo que el proveedor reconoce el crédito sin reponer estas unidades y que el crédito se aplica al cierre de la orden.</label></>}
    <p className="erp-muted">Registra únicamente devoluciones confirmadas por el proveedor. No genera automáticamente una nota fiscal ni devuelve efectivo.</p>
    {disponibles.map(l=><label key={l.id}>
      {l.nombre} · {l.almacen} · Recibido {l.recibida} · Devuelto {l.devuelta} · Disponible {l.maximo}
      <input type="hidden" name="linea" value={l.id}/>
      <input type="number" name="cantidad" min={0} max={l.maximo} step="0.001" required value={cantidades[l.id]??"0"} onChange={e=>setCantidades(a=>({...a,[l.id]:e.target.value}))}/>
    </label>)}
    <label>Referencia del crédito confirmado por el proveedor <input name="referencia" required maxLength={100} value={referencia} onChange={e=>setReferencia(e.target.value)}/></label>
    <label>Motivo <textarea name="motivo" minLength={3} maxLength={240} required value={motivo} onChange={e=>setMotivo(e.target.value)}/></label>
    <button className="btn" disabled={pending||!disponibles.length}>{pending?"Registrando…":"Confirmar devolución"}</button>
    {estado.error&&<p role="alert" className="erp-notice">{estado.error}</p>}
  </form>;
}

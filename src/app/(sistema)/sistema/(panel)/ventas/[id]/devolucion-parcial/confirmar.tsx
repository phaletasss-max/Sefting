"use client";
import { useActionState } from "react";
import { confirmarSolicitud } from "./actions";
import type { PropuestaDevolucion, OrigenReembolsoBanco } from "@/lib/sistema/solicitud-devolucion";
import { sol } from "@/lib/sistema/taller";

export function ConfirmarDevolucion({p,banco}:{p:PropuestaDevolucion;banco?:OrigenReembolsoBanco|null}){
  const [estado,action,pending]=useActionState(confirmarSolicitud,{error:""});
  return <form action={action} className="erp-form">
    <input type="hidden" name="id" value={p.id}/>
    <input type="hidden" name="venta" value={p.venta_id}/>
    <p>Importe del ajuste: {sol.format(p.total/100)}. Reducción de deuda: {sol.format(p.reduccion_deuda/100)}. Reembolso previsto: {sol.format(p.reembolso/100)}.</p>
    {p.neto_nuevo===0&&<p className="erp-notice">Cierre acumulado a saldo cero: se conserva la venta original y sus devoluciones. No equivale a anulación fiscal.</p>}
    <p>Reposiciones físicas solicitadas: {p.partidas.filter(l=>l.devolver_stock).length}. {banco?"El reembolso externo se registra en la cuenta de origen, no en caja.":"El reembolso, si corresponde, se registra como retiro de efectivo de tu turno abierto."}</p>
    <ul className="text-sm space-y-1">{p.partidas.map(l=><li key={l.linea_id} className="break-all">Línea {l.linea_id} · cantidad {l.cantidad/1000} · {l.devolver_stock?"Retorno físico":"Sin retorno físico"}{l.origen_id?" · origen "+l.origen_id:""}</li>)}</ul>
    {banco&&<><p className="erp-notice">Cuenta: {banco.nombre} · {banco.medio}. Registra solamente una devolución externa ya verificada en el proveedor/extracto. El ERP no transfiere dinero. No repitas la operación externa si el registro falla.</p><label>Número de operación externa <input name="operacion" required pattern="[A-Za-z0-9][A-Za-z0-9-]{2,79}" maxLength={80}/></label></>}
    <label><input type="checkbox" name="confirmacion" value="si" required/> {banco?"Confirmo el retorno físico indicado y que verifiqué el reembolso externo en la cuenta original por el importe exacto.":"Confirmo que revisé las unidades, su retorno físico cuando corresponde y el reembolso en efectivo indicado."}</label>
    <button className="btn" disabled={pending}>{pending?"Confirmando…":p.neto_nuevo===0?"Confirmar cierre acumulado":"Ejecutar devolución parcial"}</button>
    {estado.error&&<p role="alert">{estado.error}</p>}
  </form>;
}

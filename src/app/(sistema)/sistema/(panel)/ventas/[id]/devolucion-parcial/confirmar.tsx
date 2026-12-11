"use client";
import { useActionState } from "react";
import { confirmarSolicitud } from "./actions";
import type { PropuestaDevolucion } from "@/lib/sistema/solicitud-devolucion";
import { sol } from "@/lib/sistema/taller";

export function ConfirmarDevolucion({p}:{p:PropuestaDevolucion}){
  const [estado,action,pending]=useActionState(confirmarSolicitud,{error:""});
  return <form action={action} className="erp-form">
    <input type="hidden" name="id" value={p.id}/>
    <input type="hidden" name="venta" value={p.venta_id}/>
    <p>Importe del ajuste: {sol.format(p.total/100)}. Reducción de deuda: {sol.format(p.reduccion_deuda/100)}. Reembolso previsto: {sol.format(p.reembolso/100)}.</p>
    {p.neto_nuevo===0&&<p className="erp-notice">Cierre acumulado a saldo cero: se conserva la venta original y sus devoluciones. No equivale a anulación fiscal.</p>}
    <p>Reposiciones físicas solicitadas: {p.partidas.filter(l=>l.devolver_stock).length}. El reembolso, si corresponde, se registra como retiro de efectivo de tu turno abierto.</p>
    <ul className="text-sm space-y-1">{p.partidas.map(l=><li key={l.linea_id} className="break-all">Línea {l.linea_id} · cantidad {l.cantidad/1000} · {l.devolver_stock?"Retorno físico":"Sin retorno físico"}{l.origen_id?" · origen "+l.origen_id:""}</li>)}</ul>
    <label><input type="checkbox" name="confirmacion" value="si" required/> Confirmo que revisé las unidades, su retorno físico cuando corresponde y el reembolso en efectivo indicado.</label>
    <button className="btn" disabled={pending}>{pending?"Confirmando…":p.neto_nuevo===0?"Confirmar cierre acumulado":"Ejecutar devolución parcial"}</button>
    {estado.error&&<p role="alert">{estado.error}</p>}
  </form>;
}

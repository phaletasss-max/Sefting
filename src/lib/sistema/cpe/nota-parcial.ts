import { z } from "zod";
import type { Venta } from "../documentos-venta/modelo.ts";
import { payloadEmision, type Comprobante } from "./pse.ts";

// Preparación OFFLINE, sin envío ni aceptación fiscal. El adaptador debe homologarse.
const cent=z.number().int().nonnegative().max(999999999999);
const partida=z.object({linea_id:z.uuid(),cantidad:z.number().int().positive().max(99999999),base:cent,igv:cent,total:cent});
const entrada=z.object({base:cent,igv:cent,total:cent,partidas:z.array(partida).min(1).max(100)});
export function prepararPayloadNcParcial(nota:Comprobante,afectado:Comprobante,motivo:string,venta:Venta,ids:string[],raw:unknown){
  const r=entrada.safeParse(raw);
  if(!r.success||nota.tipo!=="nota_credito"||afectado.tipo==="nota_credito"||nota.serie[0]!==afectado.serie[0]||motivo.trim().length<3||motivo.trim().length>240)
    throw Error("Datos de nota parcial inválidos.");
  if(ids.length!==venta.lineas.length||new Set(ids).size!==ids.length||!ids.every(x=>z.uuid().safeParse(x).success))
    throw Error("No hay identificación inequívoca de líneas originales.");
  const p=r.data;
  if(!p.total||p.total>=venta.totales.total||p.base+p.igv!==p.total||new Set(p.partidas.map(l=>l.linea_id)).size!==p.partidas.length)
    throw Error("El importe debe ser parcial y conciliado.");
  const lineas=p.partidas.map(l=>{
    const i=ids.indexOf(l.linea_id), original=venta.lineas[i];
    if(!original||original.afectacion!=="10"||l.cantidad/1000>original.cantidad||l.base>original.subtotal||l.igv>original.igv||l.base+l.igv!==l.total)
      throw Error("Línea fuera del documento original.");
    const proporcional=(importe:number)=>Math.round(importe*l.cantidad/(original.cantidad*1000));
    if(l.base!==proporcional(original.subtotal)||l.igv!==proporcional(original.igv))throw Error("El ajuste no concilia con la línea original.");
    return {...original,cantidad:l.cantidad/1000,subtotal:l.base,igv:l.igv,descuento:0};
  });
  if(lineas.reduce((a,l)=>a+l.subtotal,0)!==p.base||lineas.reduce((a,l)=>a+l.igv,0)!==p.igv)throw Error("El detalle no cuadra.");
  const parcial:Venta={...venta,lineas,totales:{subtotal:p.base,igv:p.igv,total:p.total}};
  return {...payloadEmision(nota,parcial),total:(p.total/100).toFixed(2),enviar_automaticamente_a_la_sunat:false,
    documento_que_se_modifica_tipo:afectado.tipo==="factura"?1:2,
    documento_que_se_modifica_serie:afectado.serie,documento_que_se_modifica_numero:afectado.numero,
    tipo_de_nota_de_credito:7,observaciones:motivo.trim()};
}

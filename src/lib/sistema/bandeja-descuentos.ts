import { z } from "zod";

export const bandejaDescuentos=z.object({
 cantidad:z.number().int().nonnegative(),
 filas:z.array(z.object({
  id:z.uuid(),cotizacion_id:z.uuid(),codigo:z.string(),version:z.number().int().positive(),
  revision:z.number().int().positive(),estado_cotizacion:z.string(),solicitado_por:z.string(),
  solicitado_en:z.string(),motivo_solicitud:z.string(),estado:z.enum(["pendiente","aprobada","rechazada"]),
  resuelto_en:z.string().nullable(),resuelto_por:z.string().nullable(),motivo_resolucion:z.string().nullable(),
  tope:z.number().nonnegative(),descuento:z.number().nonnegative(),porcentaje:z.number().nonnegative(),
  max_linea:z.number().nonnegative(),vigente:z.boolean(),resoluble:z.boolean(),
 })).max(100),
});
export function filtroBandejaDesc(d:Record<string,string|string[]|undefined>){
 const estado=d.estado==="historial"?"historial":"pendientes";
 const n=typeof d.pagina==="string"&&/^\d{1,4}$/.test(d.pagina)?Number(d.pagina):1;
 const pagina=Math.max(1,Math.min(2001,n));
 return {estado,pagina,desde:(pagina-1)*50};
}

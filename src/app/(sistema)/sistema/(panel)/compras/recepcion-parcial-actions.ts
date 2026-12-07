"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { accesoAccion } from "@/lib/sistema/acceso-accion";
import { registrarDenegado } from "@/lib/sistema/permisos";
import { lineasRecepcion } from "@/lib/sistema/recepcion-parcial";

export async function recibirParcial(_prev:{error:string},form:FormData) {
  const {client,profile}=await accesoAccion("compra.recibir");
  const d=z.object({
    solicitud:z.uuid(),compra:z.uuid(),
    referencia:z.string().trim().max(100),
    vence:z.union([z.iso.date(),z.literal("")]),
  }).safeParse(Object.fromEntries(form));
  const lineas=lineasRecepcion(form);
  if(!d.success||!lineas)return {error:"Selecciona cantidades válidas para recibir."};
  const q=await client.rpc("recibir_compra_parcial_erp",{
    p_id:d.data.solicitud,p_compra:d.data.compra,p_lineas:lineas,
    p_referencia:d.data.referencia,p_vence:d.data.vence||null,
  });
  if(q.error) {
    await registrarDenegado(client,q.error);
    return {error:q.error.code==="22023"||q.error.code==="42501"?q.error.message:"No se confirmó la recepción. Reintenta con la misma solicitud o comprueba el pendiente."};
  }
  const r=z.object({id:z.uuid(),completa:z.boolean()}).safeParse(q.data);
  if(!r.success||r.data.id!==d.data.solicitud)return {error:"Respuesta no confirmada; comprueba la orden antes de continuar."};
  redirect(profile.rol==="admin"?"/sistema/compras/"+d.data.compra+"?parcial=1":"/sistema/compras?recibida=1");
}

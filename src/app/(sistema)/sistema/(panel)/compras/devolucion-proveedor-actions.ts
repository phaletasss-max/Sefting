"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { lineasRecepcion } from "@/lib/sistema/recepcion-parcial";

export async function devolverProveedor(_prev:{error:string},form:FormData) {
  const {client}=await requireAccess(true);
  const datos=z.object({solicitud:z.uuid(),compra:z.uuid(),referencia:z.string().trim().min(1).max(100),motivo:z.string().trim().min(3).max(240)}).safeParse(Object.fromEntries(form));
  const lineas=lineasRecepcion(form);
  if(!datos.success||!lineas)return {error:"Revisa las cantidades, referencia y motivo."};
  const q=await client.rpc("devolver_compra_erp",{
    p_id:datos.data.solicitud,p_compra:datos.data.compra,p_lineas:lineas,
    p_referencia:datos.data.referencia,p_motivo:datos.data.motivo,
  });
  if(q.error)return {error:q.error.code==="22023"||q.error.code==="42501"?q.error.message:q.error.code==="23505"?"Esa referencia ya se registró para este proveedor; verifica el historial.":"No se confirmó la devolución; verifica el historial antes de registrar otra."};
  if(q.data!==datos.data.solicitud)return {error:"Respuesta no confirmada. Verifica el historial."};
  redirect("/sistema/compras/"+datos.data.compra+"?devolucion=1#devoluciones");
}

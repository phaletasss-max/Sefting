"use server";
import { z } from "zod";
import { notFound,redirect } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { cantidadesSolicitud, propuestaDevolucion, type PropuestaDevolucion } from "@/lib/sistema/solicitud-devolucion";
export async function guardarSolicitud(_prev:{error:string;propuesta:PropuestaDevolucion|null},form:FormData){
  const {client,profile}=await requireAccess();
  if(!["admin","caja"].includes(profile.rol))notFound();
  const d=z.object({id:z.uuid(),venta:z.uuid(),motivo:z.string().trim().min(3).max(240)}).safeParse(Object.fromEntries(form));
  const lineas=cantidadesSolicitud(form);
  if(!d.success||!lineas)return {error:"Revisa cantidades y motivo.",propuesta:null};
  const q=await client.rpc("guardar_solicitud_devolucion_parcial_erp",{p_id:d.data.id,p_venta:d.data.venta,p_motivo:d.data.motivo,p_lineas:lineas});
  const p=propuestaDevolucion.safeParse(q.data);
  if(q.error||!p.success||p.data.id!==d.data.id||p.data.venta_id!==d.data.venta)return {
    error:q.error?.code==="22023"?q.error.message:"No se pudo confirmar la propuesta. Consulta el historial.",propuesta:null,
  };
  return {error:"",propuesta:p.data};
}

export async function confirmarSolicitud(_prev:{error:string},form:FormData){
  const {client,profile}=await requireAccess(true);
  if(profile.rol!=="admin")notFound();
  const d=z.object({id:z.uuid(),venta:z.uuid(),confirmacion:z.literal("si"),operacion:z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9-]{2,79}$/).optional()}).safeParse(Object.fromEntries(form));
  if(!d.success)return {error:"Confirma los importes, los productos y el reembolso."};
  const q=d.data.operacion?await client.rpc("confirmar_devolucion_parcial_banco_erp",{p_id:d.data.id,p_venta:d.data.venta,p_operacion:d.data.operacion,p_confirmacion:true}):await client.rpc("confirmar_devolucion_parcial_erp",{p_id:d.data.id,p_venta:d.data.venta,p_confirmacion:true});
  if(q.error||q.data!==d.data.id)return {error:q.error?.code==="22023"||q.error?.code==="42501"?q.error.message:"No se confirmó la operación. Verifica el historial antes de reintentar."};
  redirect("/sistema/ventas/"+d.data.venta+"/devolucion-parcial?ejecutada="+d.data.id);
}

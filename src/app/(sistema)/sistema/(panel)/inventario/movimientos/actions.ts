"use server";
import {z} from "zod";
import {redirect} from "next/navigation";
import {requireAccess} from "@/lib/sistema/auth";
const reason=z.string().trim().min(2).max(500);
const amount=z.string().regex(/^\d{1,9}(?:\.\d{1,4})?$/).refine(v=>Number(v)>0);
const formSchema=z.object({solicitud:z.uuid(),tipo:z.enum(["entrada","salida","transferencia"]),origen:z.uuid(),destino:z.union([z.uuid(),z.literal("")]),cantidad:amount,costo:z.union([z.literal(""),z.string().regex(/^\d{1,12}(?:\.\d{1,4})?$/)]),motivo:reason});
const page="/sistema/inventario/movimientos";
const messages=["Costo de entrada inválido u obligatorio","Reversión valorizada: existen movimientos posteriores; conciliación requerida","Valorización inconsistente: conciliación requerida","Stock negativo bloqueado","Almacén destino inválido","Saldo de origen inexistente","Saldos duplicados: conciliar destino","Conciliar y cerrar apertura histórica primero","Solicitud reutilizada con datos distintos","Documento ya revertido","Documento no reversible","Producto o almacén no habilitado","Almacén principal o con saldo: no se puede inactivar","Nombre de almacén duplicado"];
function result(error?:{message:string}|null, target=page){
 const msg=error?messages.find(m=>error.message.includes(m))??"Operación rechazada. Revisa los datos y permisos.":null;
 redirect(target+"?"+(msg?new URLSearchParams({error:msg}):"ok=1"));
}
export async function registerMovement(form:FormData){
 const {client}=await requireAccess(true);
 const p=formSchema.safeParse(Object.fromEntries(form));if(!p.success)redirect(page+"?error=Datos+inválidos");
 const v=p.data;
 if((v.tipo==="entrada")!==Boolean(v.costo))redirect(page+"?error=Indica+costo+solo+para+entrada");
 if(v.tipo==="transferencia"&&!v.destino||v.tipo!=="transferencia"&&v.destino)redirect(page+"?error=Revisa+el+almacén+destino");
 const r=await client.rpc("registrar_documento_stock",{p_solicitud:v.solicitud,p_tipo:v.tipo,p_origen:v.origen,p_destino:v.destino||null,p_cantidad:v.cantidad,p_motivo:v.motivo,p_costo:v.costo||null});result(r.error);
}
export async function reverseMovement(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({documento:z.uuid(),solicitud:z.uuid(),motivo:reason}).safeParse(Object.fromEntries(form));if(!p.success)redirect(page+"?error=Datos+inválidos");
 const r=await client.rpc("revertir_documento_stock",{p_documento:p.data.documento,p_solicitud:p.data.solicitud,p_motivo:p.data.motivo});result(r.error);
}
export async function saveWarehouse(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({id:z.union([z.uuid(),z.literal("")]),nombre:z.string().trim().min(2).max(100)}).safeParse(Object.fromEntries(form));if(!p.success)redirect("/sistema/inventario/almacenes?error=Datos+inválidos");
 const r=await client.rpc("guardar_almacen_erp",{p_id:p.data.id||null,p_nombre:p.data.nombre,p_activo:form.has("activo")});result(r.error,"/sistema/inventario/almacenes");
}

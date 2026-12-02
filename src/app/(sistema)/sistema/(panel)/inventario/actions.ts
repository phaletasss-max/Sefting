"use server";
import {z} from "zod";
import {redirect} from "next/navigation";
import {requireAccess} from "@/lib/sistema/auth";
const delta=z.string().regex(/^-?\d{1,9}(?:\.\d{1,4})?$/).refine(v=>Number(v)!==0);
const reason=z.string().trim().min(2).max(500);
export async function adjustStock(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({id:z.uuid(),delta,razon:reason}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/inventario/ajuste?error=1");
 const r=await client.rpc("ajustar_stock_erp",{existencia:p.data.id,delta:p.data.delta,razon:p.data.razon});
 redirect("/sistema/inventario/ajuste?"+(r.error?"error=1":"ok=1"));
}
export async function openStock(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({producto:z.uuid(),almacen:z.uuid(),delta,razon:reason}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/inventario/ajuste?error=1");
 const r=await client.rpc("abrir_saldo_erp",p.data);
 redirect("/sistema/inventario/ajuste?"+(r.error?"error=1":"ok=1"));
}
export async function sealOpening(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.literal("CERRAR APERTURA").safeParse(form.get("confirmacion"));
 if(!p.success)redirect("/sistema/inventario/ajuste?error=1");
 const r=await client.rpc("cerrar_apertura_legacy_erp",{confirmacion:p.data});
 redirect("/sistema/inventario/ajuste?"+(r.error?"error=1":"ok=1"));
}

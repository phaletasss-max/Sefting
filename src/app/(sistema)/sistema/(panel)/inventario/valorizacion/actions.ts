"use server";
import {z} from "zod";
import {redirect} from "next/navigation";
import {requireAccess} from "@/lib/sistema/auth";
export async function reconcileValue(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({id:z.uuid(),costo:z.string().regex(/^\d{1,12}(?:\.\d{1,4})?$/),motivo:z.string().trim().min(2).max(500)}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/inventario/valorizacion?error=1");
 const r=await client.rpc("conciliar_valor_stock_erp",{p_existencia:p.data.id,p_costo:p.data.costo,p_motivo:p.data.motivo});
 redirect("/sistema/inventario/valorizacion?"+(r.error?"error=1":"ok=1"));
}

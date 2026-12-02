"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
export async function saveCategory(form:FormData){
 const {client}=await requireAccess(true);
 const data=z.object({id:z.union([z.uuid(),z.literal("")]),nombre:z.string().trim().min(1).max(100)}).safeParse(Object.fromEntries(form));
 if(!data.success)redirect("/sistema/productos/categorias?error=1");
 const r=await client.rpc("guardar_categoria_erp",{p_id:data.data.id||null,p_nombre:data.data.nombre,p_activo:form.has("activo")});
 redirect("/sistema/productos/categorias?"+(r.error?"error=1":"ok=1"));
}
export async function deleteCategory(form:FormData){
 const {client}=await requireAccess(true);
 const id=z.uuid().safeParse(form.get("id"));
 if(!id.success)redirect("/sistema/productos/categorias?error=1");
 const r=await client.rpc("eliminar_categoria_erp",{p_id:id.data});
 redirect("/sistema/productos/categorias?"+(r.error?"error=used":"ok=1"));
}

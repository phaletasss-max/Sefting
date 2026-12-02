"use server";
import {z} from "zod";
import {redirect} from "next/navigation";
import {requireAccess} from "@/lib/sistema/auth";
const percent=z.string().regex(/^\d{1,3}(?:\.\d{1,2})?$/).refine(v=>Number(v)<=100);
export async function saveConfig(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({igv:percent,descuento:percent,vigencia:z.coerce.number().int().min(1).max(365)}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/config?error=1");
 const r=await client.rpc("guardar_configuracion_erp",{...p.data,negativo:form.has("negativo"),incluye_igv:form.has("incluye_igv"),exigir_acta:form.has("exigir_acta")});
 redirect("/sistema/config?"+(r.error?"error=1":"ok=1"));
}
export async function saveSeries(form:FormData){
 const {client}=await requireAccess(true);
 const p=z.object({p_tipo:z.enum(["cotizacion","orden","acta"]),p_prefijo:z.string().trim().regex(/^[A-Z0-9-]{1,20}$/),p_digitos:z.coerce.number().int().min(3).max(12)}).safeParse(Object.fromEntries(form));
 if(!p.success)redirect("/sistema/config?error=1");
 const r=await client.rpc("configurar_correlativo_erp",p.data);
 redirect("/sistema/config?"+(r.error?"error=1":"ok=1"));
}

export async function saveConsumption(form:FormData){
 const {client}=await requireAccess(true);
 const warehouse=z.union([z.uuid(),z.literal("")]).safeParse(form.get("almacen"));
 if(!warehouse.success)redirect("/sistema/config?error=consumo");
 const r=await client.rpc("configurar_consumo_orden_erp",{p_activo:form.has("consumo"),p_almacen:warehouse.data||null});
 redirect("/sistema/config?"+(r.error?"error=consumo":"ok=1"));
}

"use server";
import { z } from "zod";
import { redirect } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
const decimal = (places: number) => z.string().regex(new RegExp("^\\d{1,8}(?:\\.\\d{1," + places + "})?$"));
const schema = z.object({
 id: z.union([z.uuid(), z.literal("")]),
 codigo: z.string().trim().min(1).max(80),
 nombre: z.string().trim().min(2).max(180),
 categoria: z.string().trim().min(1).max(100),
 marca: z.string().trim().max(100),
 descripcion: z.string().trim().max(2000),
 unidad: z.string().trim().min(1).max(30),
 tipo: z.enum(["almacenable","servicio","combo"]),
 precio: decimal(2),
 costo: z.union([decimal(4),z.literal("")]),
 stock_minimo: decimal(4),
 activo: z.boolean(), afecta: z.boolean(), controla_stock: z.boolean(), publicar_web: z.boolean(),
}).refine(p => !p.controla_stock || p.tipo === "almacenable");
export async function saveProduct(form: FormData) {
 const { client } = await requireAccess(true);
 const raw = Object.fromEntries(form);
 const data = schema.safeParse({...raw,activo:form.has("activo"),afecta:form.has("afecta"),controla_stock:form.has("controla_stock"),publicar_web:form.has("publicar_web")});
 const id = z.uuid().safeParse(raw.id);
 const back = id.success ? "/sistema/productos/"+id.data+"/editar" : "/sistema/productos/nuevo";
 if (!data.success) redirect(back+"?error=1");
 const { afecta, ...p } = data.data;
 const r = await client.rpc("guardar_catalogo_erp",{p:{...p,afecto_igv:afecta}});
 if (r.error) redirect(back+"?error=1");
 redirect("/sistema/productos/"+r.data);
}

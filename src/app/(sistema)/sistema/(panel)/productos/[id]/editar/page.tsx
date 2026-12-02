import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { ProductForm } from "../../form";
import type { CatalogRow } from "../../types";
export default async function Edit({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string}>}) {
 const {client}=await requireAccess(true);
 const id=z.uuid().safeParse((await params).id);
 if(!id.success)notFound();
 const [r,c,cats]=await Promise.all([client.rpc("detalle_catalogo_erp",{producto:id.data}),client.from("producto_costos").select("costo").eq("id",id.data).maybeSingle(),client.from("categorias_catalogo").select("nombre,activo").order("nombre")]);
 const product=(r.data as CatalogRow[]|null)?.[0];
 if(!product||c.error||cats.error)notFound();
 return <><h1>Editar producto</h1>{(await searchParams).error&&<p role="alert">Datos inválidos o código duplicado.</p>}<section className="erp-panel erp-card"><ProductForm product={product} cost={c.data?.costo} categories={cats.data??[]}/></section></>;
}

import { requireAccess } from "@/lib/sistema/auth";
import { ProductForm } from "../form";
export default async function Create({searchParams}:{searchParams:Promise<{error?:string}>}) {
 const {client}=await requireAccess(true);
 const cats=await client.from("categorias_catalogo").select("nombre,activo").order("nombre");
 return <><h1>Nuevo producto o servicio</h1>{(await searchParams).error&&<p role="alert">Datos inválidos o código duplicado.</p>}<section className="erp-panel erp-card"><ProductForm categories={cats.data??[]}/></section></>;
}

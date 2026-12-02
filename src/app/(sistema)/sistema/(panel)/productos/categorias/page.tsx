import Link from "next/link";
import {requireAccess} from "@/lib/sistema/auth";
import {saveCategory,deleteCategory} from "./actions";
export default async function Categories({searchParams}:{searchParams:Promise<{error?:string;ok?:string}>}){
 const {client}=await requireAccess(true);
 const [r,p]=await Promise.all([client.from("categorias_catalogo").select("id,nombre,activo").order("nombre"),searchParams]);
 return <><Link className="underline" href="/sistema/productos">Volver al catálogo</Link><h1>Categorías del catálogo</h1>
 {p.error&&<p role="alert">{p.error==="used"?"No se pudo eliminar. Si tiene productos asociados, inactiva la categoría.":"No se pudo guardar. Verifica nombre y permisos."}</p>}
 {p.ok&&<p role="status">Operación guardada.</p>}{r.error&&<p role="alert">No se pudo consultar.</p>}
 <section className="erp-panel erp-card"><h2>Nueva categoría</h2><form action={saveCategory} className="erp-form erp-fields"><input type="hidden" name="id" value=""/><label>Nombre<input name="nombre" required maxLength={100}/></label><label><input name="activo" type="checkbox" defaultChecked/> Activa</label><button className="btn">Crear</button></form></section>
 {r.data?.map(c=><section key={c.id} className="erp-panel erp-card"><form className="erp-form erp-fields" action={saveCategory}><input type="hidden" name="id" value={c.id}/><label>Nombre<input name="nombre" required maxLength={100} defaultValue={c.nombre}/></label><label><input type="checkbox" name="activo" defaultChecked={c.activo}/> Activa</label><button className="btn">Guardar</button></form><form action={deleteCategory} className="mt-3"><input type="hidden" name="id" value={c.id}/><button className="btn btn-outline">Eliminar si no tiene productos</button></form></section>)}</>;
}

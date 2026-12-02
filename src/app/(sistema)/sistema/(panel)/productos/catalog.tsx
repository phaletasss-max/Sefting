import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import type { CatalogRow } from "./types";
import { sol } from "@/lib/sistema/taller";
export async function Catalog({searchParams,services=false}:{searchParams:Promise<{q?:string;pagina?:string}>;services?:boolean}) {
 const {client,profile}=await requireAccess();
 if(profile.rol==="mecanico") notFound();
 const params=await searchParams;
 const q=z.string().trim().max(80).catch("").parse(params.q);
 const pagina=z.coerce.number().int().min(1).max(1000).catch(1).parse(params.pagina);
 const result=await client.rpc("listar_catalogo_erp",{termino:q,clase:services?"servicio":"producto",pagina});
 const rows=(result.data??[]) as CatalogRow[];
 const route=services?"/sistema/servicios":"/sistema/productos";
 const url=(page:number)=>route+"?"+new URLSearchParams({q,pagina:String(page)});
 return <><h1>{services?"Servicios":"Repuestos e insumos"}</h1>
 {profile.rol==="admin"&&<Link className="btn" href="/sistema/productos/nuevo">Nuevo producto o servicio</Link>}
 {profile.rol==="admin"&&<Link className="btn btn-outline ml-2" href="/sistema/productos/categorias">Administrar categorías</Link>}
 <section className="erp-panel erp-card"><form action={route} className="erp-form erp-fields"><label>Buscar<input name="q" type="search" maxLength={80} defaultValue={q}/></label><button className="btn">Buscar</button></form>
 {result.error?<p role="alert">No se pudo consultar el catálogo.</p>:<div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Código</th><th>Nombre</th><th>Precio de catálogo</th><th>Estado</th></tr></thead><tbody>{rows.slice(0,25).map(r=><tr key={r.id}><td>{r.codigo}</td><td><Link className="underline" href={"/sistema/productos/"+r.id}>{r.nombre}</Link></td><td>{r.precio===null?"Sin precio":sol.format(Number(r.precio))}</td><td>{r.activo?"Activo":"Inactivo"}</td></tr>)}</tbody></table></div>}
 {!rows.length&&!result.error&&<p>Sin resultados.</p>}
 <nav className="flex gap-3 mt-4" aria-label="Páginas del catálogo">{pagina>1&&<Link href={url(pagina-1)}>Anterior</Link>}{rows.length>25&&pagina<1000&&<Link href={url(pagina+1)}>Siguiente</Link>}</nav></section></>;
}

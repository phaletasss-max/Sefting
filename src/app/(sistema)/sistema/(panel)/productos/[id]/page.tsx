import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import type { CatalogRow } from "../types";
import { sol } from "@/lib/sistema/taller";
export default async function Detail({params}:{params:Promise<{id:string}>}) {
 const {client,profile}=await requireAccess();
 const id=z.uuid().safeParse((await params).id);
 if(!id.success||profile.rol==="mecanico")notFound();
 const result=await client.rpc("detalle_catalogo_erp",{producto:id.data});
 const row=(result.data as CatalogRow[]|null)?.[0];
 if(!row)notFound();
 const cost=profile.rol==="admin"?await client.from("producto_costos").select("costo").eq("id",row.id).maybeSingle():null;
 return <><Link href="/sistema/productos">Volver al catálogo</Link><h1>{row.nombre}</h1><section className="erp-panel erp-card"><p>{row.codigo} · {row.categoria} · {row.tipo}</p><p>{row.descripcion}</p><p>Precio: {row.precio===null?"Sin precio":sol.format(Number(row.precio))}</p>{cost&&<p>Costo: {cost.data?.costo??"Sin costo"}</p>}<p>Unidad: {row.unidad} · {row.activo?"Activo":"Inactivo"}</p>{profile.rol==="admin"&&<Link className="btn" href={"/sistema/productos/"+row.id+"/editar"}>Editar</Link>}</section></>;
}

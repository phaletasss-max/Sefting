import Link from "next/link";
import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
type Alert={producto_id:string;codigo:string;nombre:string;unidad:string;saldo:number|string;minimo:number|string};
export default async function Alerts({searchParams}:{searchParams:Promise<{pagina?:string}>}){
 const {client,profile}=await requireAccess();if(profile.rol==="mecanico")notFound();
 const n=z.coerce.number().int().min(1).max(10000).catch(1).parse((await searchParams).pagina);
 const r=await client.rpc("consultar_alertas_stock_erp",{p_pagina:n});const rows=(r.data??[]) as Alert[];
 return <><Link href="/sistema/inventario">Volver a existencias</Link><h1>Alertas de stock mínimo</h1><p>Saldo físico total de almacenes activos, comparado con el mínimo del producto. Incluye productos sin existencias.</p><section className="erp-panel erp-card">{r.error&&<p role="alert">No se pudo consultar.</p>}<div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Producto</th><th>Saldo</th><th>Mínimo</th></tr></thead><tbody>{rows.slice(0,50).map(x=><tr key={x.producto_id}><td>{x.codigo} · {x.nombre}</td><td>{x.saldo} {x.unidad}</td><td>{x.minimo} {x.unidad}</td></tr>)}</tbody></table></div>{!rows.length&&!r.error&&<p>Sin alertas.</p>}<nav className="flex gap-3">{n>1&&<Link href={"/sistema/inventario/alertas?pagina="+(n-1)}>Anterior</Link>}{rows.length>50&&n<10000&&<Link href={"/sistema/inventario/alertas?pagina="+(n+1)}>Siguiente</Link>}</nav></section></>;
}

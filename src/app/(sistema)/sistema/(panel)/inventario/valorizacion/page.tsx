import Link from "next/link";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
type Val={id:string;codigo:string;nombre:string;almacen:string;saldo:number|string;costo_promedio:number|string|null;valor:number|string|null;origen:string|null;stock_minimo:number|string};
const money=new Intl.NumberFormat("es-PE",{style:"currency",currency:"PEN",maximumFractionDigits:2});
const cost=new Intl.NumberFormat("es-PE",{minimumFractionDigits:4,maximumFractionDigits:8});
export default async function Valuation({searchParams}:{searchParams:Promise<{q?:string;pagina?:string}>}){
 const {client}=await requireAccess(true);const p=await searchParams,q=z.string().trim().max(80).catch("").parse(p.q),n=z.coerce.number().int().min(1).max(10000).catch(1).parse(p.pagina);
 const r=await client.rpc("consultar_valorizacion_erp",{p_termino:q,p_pagina:n});const rows=(r.data??[]) as Val[];
 const url=(page:number)=>"/sistema/inventario/valorizacion?"+new URLSearchParams({q,pagina:String(page)});
 return <><Link href="/sistema/inventario">Volver a existencias</Link><h1>Valorización de existencias</h1><p>Promedio ponderado por saldo de almacén. Los costos de referencia histórica requieren conciliación. Los saldos sin valor conocido no se muestran como cero.</p><section className="erp-panel erp-card"><form action="/sistema/inventario/valorizacion" className="erp-form erp-fields"><label>Producto o código<input name="q" maxLength={80} defaultValue={q}/></label><button className="btn">Buscar</button></form>{r.error&&<p role="alert">No se pudo consultar valorización.</p>}
 <div className="erp-table-wrap"><table className="erp-table"><thead><tr>{["Producto","Almacén","Saldo","Costo promedio","Valor","Origen / alerta por saldo"].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{rows.slice(0,50).map(x=><tr key={x.id}><td>{x.codigo} · {x.nombre}</td><td>{x.almacen}</td><td>{x.saldo}</td><td>{x.costo_promedio===null?"Sin conciliar":cost.format(Number(x.costo_promedio))}</td><td>{x.valor===null?"Sin conciliar":money.format(Number(x.valor))}</td><td>{x.origen??"Sin conciliar"}{Number(x.stock_minimo)>0&&Number(x.saldo)<=Number(x.stock_minimo)&&<p>Saldo bajo (referencia de mínimo por producto)</p>}</td></tr>)}</tbody></table></div>{!rows.length&&!r.error&&<p>Sin resultados.</p>}<nav className="flex gap-3">{n>1&&<Link href={url(n-1)}>Anterior</Link>}{rows.length>50&&n<10000&&<Link href={url(n+1)}>Siguiente</Link>}</nav></section></>;
}

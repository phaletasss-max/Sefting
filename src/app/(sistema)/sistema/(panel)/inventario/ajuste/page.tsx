import Link from "next/link";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {adjustStock,openStock,sealOpening} from "../actions";
type Balance={id:string;codigo:string;nombre:string;almacen:string;saldo:number|string};
type Product={id:string;codigo:string;nombre:string;activo:boolean;controla_stock:boolean};
export default async function Adjust({searchParams}:{searchParams:Promise<{q?:string;error?:string;ok?:string}>}){
 const {client}=await requireAccess(true);
 const p=await searchParams;const q=z.string().trim().max(80).catch("").parse(p.q);
 const [balances,products,warehouses,cfg]=await Promise.all([client.rpc("listar_saldos_erp",{termino:q}),client.rpc("listar_catalogo_erp",{termino:q,clase:"producto",pagina:1}),client.from("almacenes").select("id,nombre").eq("activo",true).order("nombre"),client.from("configuracion_erp").select("apertura_legacy_cerrada,stock_negativo").eq("clave","principal").single()]);
 return <><Link href="/sistema/inventario" className="underline">Volver a existencias</Link><h1>Ajustes de stock</h1>
 {p.error&&<p role="alert" className="erp-notice">Operación rechazada. Comprueba saldo, apertura, permisos y motivo.</p>}{p.ok&&<p role="status">Operación registrada.</p>}
 {(balances.error||products.error||warehouses.error||cfg.error)&&<p role="alert">Error al consultar inventario.</p>}
 <section className="erp-panel erp-card"><p>Los ajustes generan movimientos auditados, no editan saldos directamente. Stock negativo: {cfg.data?.stock_negativo?"permitido":"bloqueado"}.</p>
 <form action="/sistema/inventario/ajuste" className="erp-form erp-fields"><label>Buscar por nombre o código<input name="q" defaultValue={q} maxLength={80}/></label><button className="btn">Buscar</button></form></section>
 <section className="erp-panel erp-card"><h2>Ajustar un saldo existente</h2><p>Hasta 200 resultados. Usa la búsqueda para encontrar el saldo exacto.</p>
 <form action={adjustStock} className="erp-form erp-fields"><label>Producto y almacén<select name="id" required><option value="">Seleccionar</option>{((balances.data??[]) as Balance[]).map(r=><option key={r.id} value={r.id}>{r.codigo} · {r.nombre} · {r.almacen} · saldo {r.saldo}</option>)}</select></label><label>Variación (+ ingreso / − salida)<input name="delta" type="number" step=".0001" required/></label><label>Motivo<textarea name="razon" required minLength={2} maxLength={500}/></label><button className="btn">Registrar movimiento</button></form></section>
 {cfg.data&&!cfg.data.apertura_legacy_cerrada&&<section className="erp-panel erp-card"><h2>Apertura histórica pendiente</h2><p>Importa el stock anterior primero. Cerrar manualmente impide para siempre cargar ese stock como apertura; solo quedarán informes de diferencias.</p><form action={sealOpening} className="erp-form"><label>Escribe CERRAR APERTURA si no existe stock anterior<input name="confirmacion" required/></label><button className="btn btn-outline">Cerrar apertura sin importación</button></form></section>}
 {cfg.data?.apertura_legacy_cerrada&&<section className="erp-panel erp-card"><h2>Crear saldo operativo</h2><p>Busca el producto. Se muestran hasta 26 resultados; no se duplican saldos por producto y almacén.</p><form action={openStock} className="erp-form erp-fields"><label>Producto<select name="producto" required><option value="">Seleccionar</option>{((products.data??[]) as Product[]).filter(r=>r.activo&&r.controla_stock).map(r=><option key={r.id} value={r.id}>{r.codigo} · {r.nombre}</option>)}</select></label><label>Almacén<select name="almacen" required><option value="">Seleccionar</option>{warehouses.data?.map(a=><option key={a.id} value={a.id}>{a.nombre}</option>)}</select></label><label>Variación<input name="delta" type="number" step=".0001" required/></label><label>Motivo<textarea name="razon" required minLength={2} maxLength={500}/></label><button className="btn">Crear saldo y movimiento</button></form></section>}</>;
}

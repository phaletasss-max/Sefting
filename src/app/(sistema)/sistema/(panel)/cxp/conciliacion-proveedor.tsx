import Link from "next/link";
import type {SupabaseClient} from "@supabase/supabase-js";
import {leerConciliacionProveedor} from "@/lib/sistema/conciliacion-proveedor";
import {sol} from "@/lib/sistema/taller";
import {Desplegable} from "@/components/sistema/desplegable";
export async function ConciliacionProveedor({client}:{client:SupabaseClient}){
 const q=await client.rpc("conciliacion_creditos_proveedor_erp");
 const d=leerConciliacionProveedor(q.data);
 return <section className="erp-panel erp-card" id="creditos-proveedor">
 <h2>Conciliación de saldos a favor por proveedor</h2>
 <p className="erp-muted">Consulta únicamente. Los importes no se compensan ni se registran pagos. Excluye cuentas manuales y compras pendientes de completar. La posible compensación requiere documentación y aprobación contable.</p>
 {q.error||!d?<p role="alert">No se pudo verificar la conciliación por proveedor.</p>:<>
  <p>Proveedores con crédito: <strong>{d.cantidad}</strong> · Deuda de estos proveedores {sol.format(d.deuda)} · Crédito {sol.format(d.credito)}</p>
  <p>Máximo teórico compensable por identidad del proveedor: <strong>{sol.format(d.posible)}</strong></p>
  {d.cantidad>100&&<p>Se muestran los primeros 100 proveedores; los totales incluyen todos.</p>}
  {d.proveedores.map(p=><Desplegable key={p.id} etiqueta={p.proveedor+" · crédito "+sol.format(p.credito)}>
   <p>Deuda {sol.format(p.deuda)} · Crédito {sol.format(p.credito)} · Posible {sol.format(p.posible)}</p>
   {p.cantidad>50&&<p>Primeras 50 de {p.cantidad} órdenes.</p>}
   <ul className="space-y-2">{p.ordenes.map(o=><li key={o.id}>
    <Link className="underline" href={`/sistema/compras/${o.id}#pagos`}>OC-{o.numero}</Link>
    {" · "}{o.saldo>0?"Deuda "+sol.format(o.saldo):"A favor "+sol.format(o.saldo_favor)}{o.vence?" · vence "+o.vence:""}
   </li>)}</ul>
  </Desplegable>)}
  {!d.cantidad&&<p>No hay créditos disponibles en compras recibidas.</p>}
 </>}
 </section>;
}

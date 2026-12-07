import Link from "next/link";
import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {contextoAdicional,borradoresAdicionales} from "@/lib/sistema/adicional-ot";
import {dateTime,sol} from "@/lib/sistema/taller";

export default async function Adicionales({params}:{params:Promise<{id:string}>}){
 const {client,profile}=await requireAccess();
 const id=z.uuid().safeParse((await params).id);
 if(!id.success||!["admin","vendedor"].includes(profile.rol))notFound();
 const [c,h]=await Promise.all([client.rpc("contexto_adicional_ot_erp",{p_orden:id.data}),client.rpc("borradores_adicionales_ot_erp",{p_orden:id.data})]);
 const ctx=contextoAdicional.safeParse(c.data),hist=borradoresAdicionales.safeParse(h.data);
 return <>
  <Link className="underline" href={ctx.success?"/sistema/taller/visita/"+ctx.data.visita:"/sistema/taller"}>Volver al taller</Link>
  <h1>Borradores adicionales de la OT</h1>
  <p className="erp-notice">No son autorizaciones de trabajo ni documentos cobrables. La cotización original sigue intacta.</p>
  {ctx.success&&!c.error&&<Link className="btn" href={"/sistema/cotizaciones/nueva?orden="+id.data}>Nuevo borrador adicional</Link>}
  {h.error||!hist.success?<p role="alert">No se pudo consultar el historial.</p>:hist.data.length===0?<p>Sin borradores adicionales.</p>:hist.data.map(b=><section className="erp-panel erp-card" key={b.id}>
   <h2>Borrador · {dateTime.format(new Date(b.creado))}</h2>
   <p>Principal: <Link className="underline" href={"/sistema/cotizaciones/"+b.principal}>Ver cotización aprobada</Link> · revisión {b.revision}</p>
   <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Descripción</th><th>Cantidad</th><th>Total</th></tr></thead><tbody>{b.lineas.map(l=><tr key={l.orden}><td>{l.descripcion}</td><td>{l.cantidad} {l.unidad}</td><td>{sol.format(l.total)}</td></tr>)}</tbody></table></div>
   <p>Base {sol.format(b.subtotal)} · IGV {sol.format(b.igv)} · Total {sol.format(b.total)}</p>
   <p>Vigencia propuesta {b.vigencia} días · {b.condiciones} · {b.garantia}</p>
  </section>)}
 </>;
}

import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { contextoSolicitud,historialSolicitud } from "@/lib/sistema/solicitud-devolucion";
import { sol } from "@/lib/sistema/taller";
import { FormularioSolicitud } from "./formulario";

export default async function Solicitud({params}:{params:Promise<{id:string}>}){
  const {client,profile}=await requireAccess();
  const id=z.uuid().safeParse((await params).id);
  if(!id.success||!["admin","caja"].includes(profile.rol))notFound();
  const [c,h]=await Promise.all([
    client.rpc("contexto_devolucion_parcial_erp",{p_venta:id.data}),
    client.rpc("solicitudes_devolucion_parcial_erp",{p_venta:id.data}),
  ]);
  const ctx=contextoSolicitud.safeParse(c.data),hist=historialSolicitud.safeParse(h.data);
  return <>
    <Link className="underline" href={"/sistema/ventas/"+id.data}>Volver a venta</Link>
    <h1>Solicitud preliminar de devolución parcial</h1>
    <p className="erp-notice">No modifica venta, caja, CxC ni inventario. Las propuestas no reservan cantidades ni autorizan un reembolso.</p>
    {c.error||!ctx.success?<p role="alert">{c.error?.code==="22023"?c.error.message:"No se pudo verificar la venta."}</p>:<>
      {ctx.data.requiere_revision_fiscal&&<p>Existe un comprobante: se requiere revisión fiscal antes de ejecutar una devolución.</p>}
      <FormularioSolicitud contexto={ctx.data} solicitud={randomUUID()}/>
    </>}
    <section className="erp-panel erp-card">
      <h2>Últimas 100 propuestas</h2>
      {h.error||!hist.success?<p role="alert">No se pudo consultar el historial.</p>:hist.data.length===0?<p>Sin propuestas.</p>:<ul className="space-y-2">{hist.data.map(x=><li key={x.propuesta.id}>
        {x.motivo} · {sol.format(x.propuesta.total/100)} · {x.propuesta.id} · No ejecutada
      </li>)}</ul>}
    </section>
  </>;
}

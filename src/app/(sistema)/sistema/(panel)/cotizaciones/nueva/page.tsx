import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { contextoCotizacion } from "@/lib/sistema/contexto-cotizacion";
import { puedeGestionarCotizaciones } from "@/lib/sistema/cotizaciones";
import { vigenciaCotizacion } from "@/lib/sistema/parametros";
import { EditorCotizacion } from "./editor";
import { contextoAdicional } from "@/lib/sistema/adicional-ot";
export default async function Nueva({
  searchParams,
}: {
  searchParams: Promise<{ visita?: string; orden?: string; cliente?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!puedeGestionarCotizaciones(profile.rol)) notFound();
  const { visita,orden,cliente } = await searchParams;
  let contexto = null;
  let adicionalOrden:string|undefined;
  let clienteInicial:{id:string;nombre:string}|null=null;
  if(orden!==undefined){
    const id=z.uuid().safeParse(orden);
    if(!id.success||visita!==undefined||cliente!==undefined)notFound();
    const q=await client.rpc("contexto_adicional_ot_erp",{p_orden:id.data});
    const p=contextoAdicional.safeParse(q.data);
    if(q.error||!p.success||p.data.orden!==id.data)return <p role="alert">La orden no admite borradores adicionales.</p>;
    adicionalOrden=p.data.orden;
    contexto={visita:p.data.visita,cliente:p.data.cliente,vehiculo:p.data.vehiculo,solicitud:"Borrador adicional a "+p.data.codigo+" v"+p.data.version};
  }else if (visita !== undefined) {
    const id = z.uuid().safeParse(visita);
    if (!id.success) notFound();
    const q = await client.rpc("acta_visita_erp", { p_visita: id.data });
    if (q.error)
      return (
        <p role="alert" className="erp-notice">
          No se pudo consultar la visita. Vuelve a intentar.
        </p>
      );
    contexto = contextoCotizacion(q.data, id.data);
    if (!contexto) notFound();
  }
  if(!contexto&&cliente!==undefined){
    const id=z.uuid().safeParse(cliente);
    if(!id.success)notFound();
    const q=await client.from("clientes").select("id,nombre").eq("id",id.data).eq("activo",true).maybeSingle();
    if(q.error||!q.data)return <p role="alert">Cliente no disponible.</p>;
    clienteInicial=q.data;
  }
  return (
    <>
      <p className="erp-label">COMERCIAL</p>
      <h1>{adicionalOrden?"Nuevo borrador adicional de OT":contexto ? "Nueva cotización de taller" : "Nueva cotización"}</h1>
      {adicionalOrden&&<p className="erp-notice">Solo borrador: no autoriza trabajo, reserva stock ni modifica el presupuesto aprobado.</p>}
      <Link
        className="underline"
        href={
          contexto
            ? "/sistema/taller/visita/" + contexto.visita
            : "/sistema/cotizaciones"
        }
      >
        {contexto ? "Volver a la visita" : "Volver al historial"}
      </Link>
      <EditorCotizacion
        key={adicionalOrden??contexto?.visita??clienteInicial?.id??"mostrador"}
        adicionalOrden={adicionalOrden}
        clienteInicial={clienteInicial}
        contexto={contexto}
        solicitud={randomUUID()}
        vigenciaPorDefecto={await vigenciaCotizacion(client)}
      />
    </>
  );
}

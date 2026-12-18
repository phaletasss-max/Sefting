import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { contextoSolicitud,historialSolicitud } from "@/lib/sistema/solicitud-devolucion";
import { sol } from "@/lib/sistema/taller";
import { FormularioSolicitud } from "./formulario";
import { ConfirmarDevolucion } from "./confirmar";
import { AccionNotaParcial, PrepararNotaParcial } from "./nota-parcial";

const estadosNota: Record<string,string>={preparado:"reservada, falta enviarla",enviando:"enviada, por confirmar",pendiente:"pendiente de SUNAT",incierto:"por confirmar",aceptado:"aceptada",rechazado:"rechazada"};

export default async function Solicitud({params}:{params:Promise<{id:string}>}){
  const {client,profile}=await requireAccess();
  const id=z.uuid().safeParse((await params).id);
  if(!id.success||!["admin","caja"].includes(profile.rol))notFound();
  const [c,h,e]=await Promise.all([
    client.rpc("contexto_devolucion_parcial_erp",{p_venta:id.data}),
    client.rpc("solicitudes_devolucion_parcial_erp",{p_venta:id.data}),
    client.rpc("estado_devoluciones_parciales_erp"),
  ]);
  const ctx=contextoSolicitud.safeParse(c.data),hist=historialSolicitud.safeParse(h.data);
  const habilitada=!e.error&&e.data===true&&(!ctx.success||!ctx.data.taller||ctx.data.taller_habilitado===true);
  return <>
    <Link className="underline" href={"/sistema/ventas/"+id.data}>Volver a venta</Link>
    <h1>Solicitud preliminar de devolución parcial</h1>
    <p className="erp-notice">Una propuesta no modifica inventario, deuda ni caja. Solo una confirmación de administración ejecuta el movimiento.</p>
    {!habilitada&&<p role="status" className="erp-notice">Ejecución deshabilitada hasta aprobación del montaje; puedes guardar propuestas.</p>}
    {c.error||!ctx.success?<p role="alert">{c.error?.code==="22023"?c.error.message:"No se pudo verificar la venta."}</p>:<>
      {ctx.data.taller&&<p className="erp-notice">Taller: ajustes acumulados de venta entregada, selección de un origen por línea y propuesta, en soles, sin comprobante ni adelantos y con cobros en efectivo. El acta original no se modifica.</p>}
      {ctx.data.requiere_revision_fiscal&&<p className="erp-notice">La venta tiene boleta o factura: cada propuesta necesita su nota de crédito parcial aceptada por SUNAT antes de ejecutar la devolución.</p>}
      {ctx.data.lineas.some(l=>l.cantidad>l.devuelta)?<FormularioSolicitud contexto={ctx.data} solicitud={randomUUID()}/>:<p role="status">No quedan unidades pendientes de devolución. Consulta el historial.</p>}
    </>}
    <section className="erp-panel erp-card">
      <h2>Últimas 100 propuestas</h2>
      {h.error||!hist.success?<p role="alert">No se pudo consultar el historial.</p>:hist.data.length===0?<p>Sin propuestas.</p>:<ul className="space-y-2">{hist.data.map(x=><li key={x.propuesta.id}>
        {x.motivo} · {sol.format(x.propuesta.total/100)} · {x.propuesta.id} · {x.ejecutada?"Ejecutada":x.motivo_bloqueo?`No ejecutable: ${x.motivo_bloqueo}`:x.otra_ejecutada?"No ejecutable: otra propuesta aplicada":"Pendiente"}
        {x.nota_parcial&&<p className="erp-muted text-sm">Nota de crédito {x.nota_parcial.serie}-{x.nota_parcial.numero} · {sol.format(x.nota_parcial.total)} · {estadosNota[x.nota_parcial.estado]}{x.nota_parcial.mensaje?` · ${x.nota_parcial.mensaje}`:""}</p>}
        {profile.rol==="admin"&&!x.ejecutada&&!x.otra_ejecutada&&x.propuesta.requiere_revision_fiscal&&(!x.nota_parcial||x.nota_parcial.estado==="rechazado"?<PrepararNotaParcial venta={id.data} solicitud={x.propuesta.id} motivo={x.motivo}/>:x.nota_parcial.estado==="preparado"?<AccionNotaParcial nota={x.nota_parcial.id} accion="emitir"/>:x.nota_parcial.estado!=="aceptado"?<AccionNotaParcial nota={x.nota_parcial.id} accion="consultar"/>:null)}
        {habilitada&&profile.rol==="admin"&&ctx.success&&!c.error&&!x.ejecutada&&!x.motivo_bloqueo&&!x.otra_ejecutada&&(!x.propuesta.requiere_revision_fiscal||x.nota_parcial?.estado==="aceptado")&&<ConfirmarDevolucion p={x.propuesta} banco={x.banco}/>}
      </li>)}</ul>}
    </section>
  </>;
}

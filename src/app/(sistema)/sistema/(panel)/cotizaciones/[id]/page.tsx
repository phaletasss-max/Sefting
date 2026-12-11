import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  estadosCotizacion,
  fechaVigenciaCotizacion,
  mediosAprobacionCotizacion,
  modoEdicionCotizacion,
  origenesCotizacion,
  puedeGestionarCotizaciones,
  textosEdicionCotizacion,
} from "@/lib/sistema/cotizaciones";
import { dateTime, sol } from "@/lib/sistema/taller";
import { ReservasCotizacion } from "./reservas";
import { ConvertirAVenta, TransicionesCotizacion } from "./transiciones";
import { MonedaCotizacion } from "../../ventas/moneda/moneda-cotizacion";
import { DescuentoCotizacion } from "./descuento";
import { estadoDescuento } from "@/lib/sistema/descuento-cotizacion";
import {CorreoCotizacion} from "./correo";
import {configCorreo,correoValido,estadoCorreo} from "@/lib/sistema/correo-cotizacion";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 3 });
type Linea = {
  id: string;
  descripcion: string;
  cantidad: number;
  unidad: string;
  precio_unitario: number;
  descuento: number;
  afectacion: "gravado" | "exonerado";
  subtotal: number;
  igv: number;
  total: number;
};

export default async function DetalleCotizacion({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "vendedor", "caja"].includes(profile.rol))
    notFound();

  const { error: errorVigencia } = await client.rpc("vencer_cotizaciones", {
    p_id: id.data,
  });
  if (errorVigencia)
    return (
      <p className="erp-notice" role="alert">
        No se pudo actualizar la vigencia. Vuelve a intentar.
      </p>
    );

  const { data: c, error } = await client
    .from("resumen_cotizaciones_erp")
    .select(
      "codigo,version,origen,visita_id,creada,vence,estado,condiciones,garantia,subtotal,igv,total,presupuesto_global,motivo_rechazo,cliente,placa,lineas,reemplazada_por,enviada_en,aprobada_en,aprobada_nombre,aprobada_medio,rechazada_en,venta_id",
    )
    .eq("id", id.data)
    .maybeSingle();
  if (error)
    return (
      <p className="erp-notice" role="alert">
        No se pudo consultar la cotización. Vuelve a intentar.
      </p>
    );
  if (!c) notFound();

  const historial = await client
    .from("resumen_cotizaciones_erp")
    .select("id,version,estado,reemplazada_por")
    .eq("codigo", c.codigo)
    .order("version", { ascending: false });
  const versiones = historial.data ?? [];
  const lineas: Linea[] = c.lineas;
  const modo = puedeGestionarCotizaciones(profile.rol)
    ? modoEdicionCotizacion(c)
    : null;
  const pdf = "/sistema/cotizaciones/" + id.data + "/pdf";
  const qDescuento=c.estado==="borrador"&&!c.presupuesto_global?await client.rpc("estado_descuento_cotizacion",{p_id:id.data}):null;
  const descuento=estadoDescuento.safeParse(qDescuento?.data);
  const puedeEnviar=c.estado!=="borrador"||c.presupuesto_global||(!qDescuento?.error&&descuento.success&&(!descuento.data.requiere||descuento.data.estado==="aprobada"));

  const mostrarCorreo=profile.rol==="admin"&&!!configCorreo(process.env)&&c.estado==="enviada"&&!c.presupuesto_global&&!c.reemplazada_por;
  const contacto=mostrarCorreo?await client.from("cotizaciones_erp").select("cliente_id").eq("id",id.data).maybeSingle():null;
  const mail=contacto?.data?.cliente_id?await client.from("clientes").select("correo").eq("id",contacto.data.cliente_id).maybeSingle():null;
  const estadoMail=mostrarCorreo?await client.rpc("estado_correo_cotizacion_erp",{p_cotizacion:id.data}):null;
  const correo=correoValido.safeParse(mail?.data?.correo);
  const estado=estadoCorreo.safeParse(estadoMail?.data);
  return (
    <>
      <Link className="underline" href="/sistema/cotizaciones">
        Volver a cotizaciones
      </Link>
      <h1>Cotización {c.codigo}</h1>
      <div className="flex flex-wrap gap-3">
        {modo && (
          <Link
            className="btn btn-outline"
            href={`/sistema/cotizaciones/${id.data}/editar`}
          >
            {textosEdicionCotizacion[modo].titulo}
          </Link>
        )}
        {c.visita_id && (
          <Link
            className="btn btn-outline"
            href={"/sistema/taller/visita/" + c.visita_id}
          >
            Ver visita
          </Link>
        )}
        {c.venta_id && (
          <Link className="btn" href={"/sistema/ventas/" + c.venta_id}>
            Ver venta
          </Link>
        )}
        {pdf && (
          <a
            className="btn btn-outline"
            href={pdf}
            target="_blank"
            rel="noopener"
          >
            Ver / imprimir PDF
          </a>
        )}
        <a className="btn btn-outline" href={pdf + "?descargar=1"}>
          Descargar PDF
        </a>
      </div>

      {c.estado==="borrador"&&!c.presupuesto_global&&(descuento.success&&!qDescuento?.error?<DescuentoCotizacion id={id.data} estado={descuento.data} rol={profile.rol}/>:<p role="alert">No se pudo comprobar el límite de descuento.</p>)}
      {(modo === "borrador" || modo === "version") && puedeEnviar && (
        <section className="erp-panel erp-card">
          <h2>Registro comercial</h2>
          <TransicionesCotizacion
            id={id.data}
            visita={c.visita_id}
            estado={modo === "borrador" ? "borrador" : "enviada"}
          />
        </section>
      )}
      {mostrarCorreo&&(estadoMail?.error||contacto?.error||mail?.error||estadoMail?.data!==null&&!estado.success?<p role="alert">No se pudo verificar el estado de correo.</p>:<CorreoCotizacion id={id.data} correo={correo.success?correo.data:null} estado={estado.success?estado.data.estado:null}/>)}
      <MonedaCotizacion
        client={client}
        cotizacion={id.data}
        rol={profile.rol}
        total={Number(c.total)}
      />
      {c.estado === "aprobada" &&
        !c.presupuesto_global &&
        !c.reemplazada_por &&
        puedeGestionarCotizaciones(profile.rol) && (
          <section className="erp-panel erp-card">
            <h2>Conversión a venta</h2>
            <ConvertirAVenta id={id.data} visita={c.visita_id} />
          </section>
        )}

      <section className="erp-panel erp-card">
        <h2>Datos de la cotización</h2>
        <dl className="erp-grid">
          <div>
            <dt>Cliente</dt>
            <dd>{c.cliente}</dd>
          </div>
          <div>
            <dt>Origen</dt>
            <dd>
              {origenesCotizacion[c.origen as keyof typeof origenesCotizacion]}
            </dd>
          </div>
          {c.placa && (
            <div>
              <dt>Placa</dt>
              <dd>{c.placa}</dd>
            </div>
          )}
          <div>
            <dt>Estado</dt>
            <dd>
              {estadosCotizacion[c.estado as keyof typeof estadosCotizacion]}
              {c.reemplazada_por && " · Reemplazada"}
            </dd>
          </div>
          <div>
            <dt>Versión</dt>
            <dd>{c.version}</dd>
          </div>
          <div>
            <dt>Fecha de registro</dt>
            <dd>{dateTime.format(new Date(c.creada))}</dd>
          </div>
          <div>
            <dt>Vence</dt>
            <dd>
              {fechaVigenciaCotizacion.format(new Date(c.vence + "T00:00:00Z"))}
            </dd>
          </div>
          {c.enviada_en && (
            <div>
              <dt>Fecha de envío</dt>
              <dd>{dateTime.format(new Date(c.enviada_en))}</dd>
            </div>
          )}
          {c.aprobada_en && (
            <div>
              <dt>Fecha de aprobación</dt>
              <dd>{dateTime.format(new Date(c.aprobada_en))}</dd>
            </div>
          )}
          {c.aprobada_nombre && (
            <div>
              <dt>Aprobada por</dt>
              <dd>{c.aprobada_nombre}</dd>
            </div>
          )}
          {c.aprobada_medio && (
            <div>
              <dt>Medio de aprobación</dt>
              <dd>
                {
                  mediosAprobacionCotizacion[
                    c.aprobada_medio as keyof typeof mediosAprobacionCotizacion
                  ]
                }
              </dd>
            </div>
          )}
          {c.rechazada_en && (
            <div>
              <dt>Fecha de rechazo</dt>
              <dd>{dateTime.format(new Date(c.rechazada_en))}</dd>
            </div>
          )}
        </dl>
        {c.motivo_rechazo && (
          <div className="mt-3">
            <h3>Motivo del rechazo</h3>
            <p className="whitespace-pre-wrap break-words">
              {c.motivo_rechazo}
            </p>
          </div>
        )}
        {c.reemplazada_por && (
          <Link
            className="underline"
            href={`/sistema/cotizaciones/${c.reemplazada_por}`}
          >
            Ver versión siguiente
          </Link>
        )}
        {c.presupuesto_global && (
          <p className="erp-muted mt-3">Presupuesto global del taller.</p>
        )}
      </section>

      {historial.error && (
        <p className="erp-notice" role="alert">
          No se pudo consultar el historial de versiones.
        </p>
      )}
      {versiones.length > 1 && (
        <section className="erp-panel erp-card">
          <h2>Historial de versiones</h2>
          <ul className="grid gap-2">
            {versiones.map((version) => (
              <li key={version.id}>
                {version.id === id.data ? (
                  <span aria-current="page" className="font-semibold">
                    Versión {version.version}
                  </span>
                ) : (
                  <Link
                    className="underline"
                    href={`/sistema/cotizaciones/${version.id}`}
                  >
                    Versión {version.version}
                  </Link>
                )}
                {" · "}
                {
                  estadosCotizacion[
                    version.estado as keyof typeof estadosCotizacion
                  ]
                }
                {version.reemplazada_por && " · Reemplazada"}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="erp-panel erp-card">
        <h2>Productos y servicios</h2>
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Descripción</th>
                <th scope="col">Cantidad</th>
                <th scope="col">Unidad</th>
                <th scope="col">Precio unitario</th>
                <th scope="col">Descuento</th>
                <th scope="col">Afectación</th>
                <th scope="col">Subtotal</th>
                <th scope="col">IGV</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((linea) => (
                <tr key={linea.id}>
                  <th scope="row" className="min-w-48 break-words">
                    {linea.descripcion}
                  </th>
                  <td>{cantidad.format(linea.cantidad)}</td>
                  <td>{linea.unidad}</td>
                  <td>{sol.format(linea.precio_unitario)}</td>
                  <td>{sol.format(linea.descuento)}</td>
                  <td>
                    {linea.afectacion === "gravado" ? "Gravado" : "Exonerado"}
                  </td>
                  <td>{sol.format(linea.subtotal)}</td>
                  <td>{sol.format(linea.igv)}</td>
                  <td>{sol.format(linea.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <dl className="erp-grid mt-3">
          <div>
            <dt>Subtotal</dt>
            <dd>{sol.format(c.subtotal)}</dd>
          </div>
          <div>
            <dt>IGV</dt>
            <dd>{sol.format(c.igv)}</dd>
          </div>
          <div className="font-bold">
            <dt>Total</dt>
            <dd>{sol.format(c.total)}</dd>
          </div>
        </dl>
      </section>

      {!c.presupuesto_global && (
        <ReservasCotizacion
          client={client}
          cotizacion={id.data}
          visita={c.visita_id}
          gestiona={puedeGestionarCotizaciones(profile.rol)}
        />
      )}

      {(c.condiciones || c.garantia) && (
        <section className="erp-panel erp-card">
          <h2>Condiciones comerciales</h2>
          {c.condiciones && (
            <p className="whitespace-pre-wrap break-words">{c.condiciones}</p>
          )}
          {c.garantia && (
            <div className="mt-3">
              <h3>Garantía</h3>
              <p className="whitespace-pre-wrap break-words">{c.garantia}</p>
            </div>
          )}
        </section>
      )}
    </>
  );
}

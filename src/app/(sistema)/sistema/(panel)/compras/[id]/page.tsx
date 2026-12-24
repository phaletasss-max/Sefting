import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Desplegable } from "@/components/sistema/desplegable";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { mediosCobro } from "@/lib/sistema/ventas";
import { CorreoDocumento } from "../../correo-documento";
import { AccionAprobacion, FormularioDevolverBorrador } from "../aprobacion";
import { pendientesRecepcion,historialRecepciones,claveRecepcion } from "@/lib/sistema/recepcion-parcial";
import { FormularioRecepcionParcial } from "../recepcion-parcial";
import { lineasDevolucion, historialDevoluciones } from "@/lib/sistema/devolucion-proveedor";
import { FormularioDevolucionProveedor } from "../devolucion-proveedor";
import {
  FormularioAnulacionCompra,
  FormularioCompra,
  FormularioPagoProveedor,
  FormularioRecepcion,
} from "../formularios";

export default async function Orden({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    pago?: string;
    recibida?: string;
    corregida?: string;
    parcial?: string;
    devolucion?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "caja"].includes(profile.rol)) notFound();
  const [cabecera, lineas, deuda, pagos, filtros] = await Promise.all([
    client
      .from("compras_erp")
      .select(
        "id,numero,proveedor_id,proveedor_nombre,total,creada_en,recibida_en,recepcion_iniciada_en,vence,referencia_proveedor,anulada,motivo_anulacion,aprobacion,aprobada,aprobacion_automatica,tope_aplicado,motivo_devolucion",
      )
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("lineas_compra_erp")
      .select(
        "id,producto,producto_nombre,almacen,cantidad,costo_unitario,subtotal",
      )
      .eq("compra_id", id.data)
      .order("orden"),
    client
      .from("resumen_cxp_erp")
      .select("pagado,saldo,credito_devoluciones,saldo_favor")
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("pagos_proveedor_erp")
      .select("id,importe,medio,referencia,registrado_en")
      .eq("compra_id", id.data)
      .order("registrado_en", { ascending: false }),
    searchParams,
  ]);
  if (cabecera.error) return <p role="alert">No se pudo consultar la orden.</p>;
  if (!cabecera.data) notFound();
  const orden = cabecera.data;
  const consultaParcial = profile.rol === "admin" && orden.aprobacion === "aprobada" && !orden.anulada && !orden.recibida_en
    ? await client.rpc("pendientes_compra_parcial_erp", {p_compra:orden.id}) : null;
  const pendientes = pendientesRecepcion.safeParse(consultaParcial?.data);
  const consultaHistorial=profile.rol==="admin"&&orden.recepcion_iniciada_en?await client.rpc("historial_recepciones_compra_erp",{p_compra:orden.id}):null;
  const historial=historialRecepciones.safeParse(consultaHistorial?.data);
  const permiteParcial = process.env.SEFTING_DEVOLUCION_RECEPCION_PARCIAL === "1";
  const admiteDevolucion = profile.rol==="admin" && !orden.anulada && (orden.recibida_en || (permiteParcial && orden.recepcion_iniciada_en));
  const [devoluciones, opcionesDev] = admiteDevolucion
    ? await Promise.all([
      client.rpc("detalle_devoluciones_compra_erp",{p_compra:orden.id}),
      client.rpc("lineas_devolucion_compra_erp",{p_compra:orden.id}),
    ]) : [null,null];
  const historialDev=historialDevoluciones.safeParse(devoluciones?.data);
  const lineasDev=lineasDevolucion.safeParse(opcionesDev?.data);
  const anulable =
    profile.rol === "admin" && !orden.recibida_en && !orden.anulada && !orden.recepcion_iniciada_en;
  const corregible =
    anulable && orden.aprobacion === "borrador" && !lineas.error;
  const tope =
    orden.tope_aplicado === null ? null : sol.format(orden.tope_aplicado);
  return (
    <>
      <Link
        href={profile.rol === "admin" ? "/sistema/compras" : "/sistema/cxp"}
        className="underline"
      >
        {profile.rol === "admin"
          ? "Volver a compras"
          : "Volver a cuentas por pagar"}
      </Link>
      <h1>Orden OC-{orden.numero}</h1>
      <p>
        {orden.proveedor_nombre} · {dateTime.format(new Date(orden.creada_en))}
      </p>
      {profile.rol === "admin" && (
        <div className="flex flex-wrap gap-2">
          <a
            href={"/sistema/documento/compra/" + orden.id}
            className="btn btn-outline"
            target="_blank"
            rel="noopener"
          >
            Ver / imprimir orden
          </a>
          <a
            href={"/sistema/documento/compra/" + orden.id + "?descargar=1"}
            className="btn btn-outline"
          >
            Descargar PDF
          </a>
        </div>
      )}
      {profile.rol === "admin" && (
        <CorreoDocumento
          client={client}
          clase="orden_compra"
          referencia={orden.id}
          proveedor={orden.proveedor_id}
        />
      )}
      {profile.rol === "admin" && !orden.anulada && (
        <section className="erp-panel erp-card">
          <h2>Aprobación</h2>
          {orden.aprobacion === "aprobada" ? (
            <p>
              Aprobada
              {orden.aprobada &&
                ` el ${dateTime.format(new Date(orden.aprobada))}`}
              {orden.aprobacion_automatica
                ? ` sin revisión: no supera el tope de ${tope}.`
                : tope
                  ? ` por un administrador: supera el tope de ${tope}.`
                  : "."}
            </p>
          ) : orden.aprobacion === "por_aprobar" ? (
            <>
              <p>
                Por aprobar:{" "}
                {tope
                  ? `el total supera el tope de ${tope}.`
                  : "no hay tope de aprobación configurado."}{" "}
                Un administrador debe aprobarla antes de recibirla.
              </p>
              <div className="erp-acciones-desplegables">
                <AccionAprobacion compra={orden.id} accion="aprobar" />
                <FormularioDevolverBorrador compra={orden.id} />
              </div>
            </>
          ) : (
            <>
              <p>
                Borrador: revisa las líneas y envíala a aprobación. Si el total
                no supera el tope, se aprueba sola.
              </p>
              {orden.motivo_devolucion && (
                <p className="erp-notice" role="status">
                  Devuelta a borrador: {orden.motivo_devolucion}
                </p>
              )}
              {!lineas.error && lineas.data.length > 0 && (
                <AccionAprobacion compra={orden.id} accion="enviar" />
              )}
            </>
          )}
        </section>
      )}
      {consultaHistorial&&<section className="erp-panel erp-card"><h2>Historial de recepciones parciales</h2>{consultaHistorial.error||!historial.success?<p role="alert">No se pudo consultar el historial.</p>:<><p>{historial.data.cantidad} recepciones{historial.data.cantidad>100?" · mostrando las últimas 100":""}</p><ul className="space-y-3">{historial.data.recepciones.map(r=><li key={r.id}><strong>{dateTime.format(new Date(r.fecha))} · {r.operador}</strong><p>{r.referencia??"Sin referencia"} · {r.completa?"Completó la orden":"Recepción parcial"}</p><ul>{r.lineas.map(l=><li key={l.id}>{l.nombre} · {l.almacen} · {l.cantidad}</li>)}</ul></li>)}</ul></>}</section>}
      {orden.anulada && (
        <p className="erp-notice" role="status">
          Orden anulada el {dateTime.format(new Date(orden.anulada))} ·{" "}
          {orden.motivo_anulacion}
        </p>
      )}
      {filtros.corregida === "1" && <p role="status">Orden corregida.</p>}
      <section className="erp-panel erp-card">
        <h2>Productos</h2>
        {lineas.error ? (
          <p role="alert">No se pudieron cargar los productos.</p>
        ) : (
          <ul className="space-y-2">
            {lineas.data.map((linea) => (
              <li key={linea.id}>
                <strong>{linea.producto_nombre}</strong>
                <p>
                  {linea.almacen} · {linea.cantidad} ×{" "}
                  {sol.format(linea.costo_unitario)} ·{" "}
                  {sol.format(linea.subtotal)}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p>
          <strong>Total {sol.format(orden.total)}</strong>
        </p>
      </section>
      <section className="erp-panel erp-card">
        <h2>Recepción</h2>
        {filtros.parcial === "1" && <p role="status">Recepción registrada.</p>}
        {orden.recepcion_iniciada_en && !orden.recibida_en && <p className="erp-notice">Recibida parcialmente. Sigue registrando las cantidades pendientes.</p>}
        {orden.anulada ? (
          <p>No se recibirá: la orden está anulada.</p>
        ) : orden.recibida_en ? (
          <p role={filtros.recibida === "1" ? "status" : undefined}>
            Recibida el {dateTime.format(new Date(orden.recibida_en))}
            {orden.referencia_proveedor && ` · ${orden.referencia_proveedor}`}
            {orden.vence && ` · Vence ${orden.vence}`}
          </p>
        ) : orden.aprobacion !== "aprobada" ? (
          <p>Se podrá recibir cuando la orden esté aprobada.</p>
        ) : profile.rol === "admin" &&
          !lineas.error &&
          lineas.data.length > 0 ? (
          <>
            {consultaParcial?.error || !pendientes.success ? (
              <p role="alert">No se pudo comprobar lo pendiente. No registres otra recepción hasta verificar.</p>
            ) : (
              <FormularioRecepcionParcial key={claveRecepcion(orden.id,pendientes.data)} compra={orden.id} solicitud={randomUUID()} lineas={pendientes.data}/>
            )}
            {!orden.recepcion_iniciada_en && <Desplegable etiqueta="Recepción total (incluye fecha anterior)">
              <FormularioRecepcion compra={id.data} />
            </Desplegable>}
          </>
        ) : (
          <p>Pendiente de recepción.</p>
        )}
      </section>
      {anulable && (
        <section className="erp-panel erp-card">
          <h2>{corregible ? "Corregir o anular" : "Anular"}</h2>
          <p className="erp-muted text-sm">
            {corregible
              ? "La orden aún no se recibe: puedes corregir sus líneas o anularla. Ninguna de las dos acciones mueve el stock."
              : "Para corregir sus líneas, devuélvela antes a borrador. Anularla no mueve el stock."}
          </p>
          <div className="erp-acciones-desplegables">
            {corregible && (
              <Desplegable etiqueta="Corregir productos, cantidades o costos">
                <FormularioCompra
                  solicitud={orden.id}
                  proveedores={[]}
                  proveedorInicial={orden.proveedor_id}
                  edicion={lineas.data.map((linea) => ({
                    producto_id: linea.producto,
                    nombre: linea.producto_nombre,
                    unidad: "",
                    almacen: linea.almacen,
                    cantidad: String(linea.cantidad),
                    costo: String(linea.costo_unitario),
                  }))}
                />
              </Desplegable>
            )}
            <FormularioAnulacionCompra compra={orden.id} />
          </div>
        </section>
      )}
      {admiteDevolucion && (
        <section className="erp-panel erp-card" id="devoluciones">
          <h2>Devoluciones al proveedor</h2>
          {!orden.recibida_en && <p className="erp-notice">Recepción parcial: solo créditos confirmados sin reposición. La cuenta por pagar se reconoce al completar la orden.</p>}
          {filtros.devolucion==="1"&&<p role="status">Devolución registrada.</p>}
          {devoluciones?.error||opcionesDev?.error||!historialDev.success||!lineasDev.success?
            <p role="alert">No se pudo comprobar el historial y las cantidades disponibles.</p>:<>
            {historialDev.data.length>0&&<div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Documento</th><th>Crédito</th><th>Valor de salida</th><th>Diferencia</th></tr></thead><tbody>
              {historialDev.data.map(d=><tr key={d.id}><td>DP-{d.numero} · {d.referencia}<br/>{d.motivo}</td><td>{sol.format(d.credito)}</td><td>{sol.format(d.valor_kardex)}</td><td>{sol.format(d.diferencia)}</td></tr>)}
            </tbody></table></div>}
            <p className="erp-muted">La valoración de salida usa promedio ponderado; el crédito usa el costo original de compra. Criterio provisional pendiente de revisión contable.</p>
            {lineasDev.data.some(l=>l.maximo>0)?<Desplegable etiqueta="Registrar devolución"><FormularioDevolucionProveedor compra={orden.id} solicitud={randomUUID()} lineas={lineasDev.data} parcial={!orden.recibida_en}/></Desplegable>:<p>Sin cantidades disponibles para devolver.</p>}
            </>}
        </section>
      )}
      {orden.recibida_en && (
        <section className="erp-panel erp-card" id="pagos">
          <h2>Pagos al proveedor</h2>
          {deuda.error || !deuda.data || pagos.error ? (
            <p role="alert">No se pudo consultar el saldo o los pagos.</p>
          ) : (
            <>
              <p>
                Pagado {sol.format(deuda.data.pagado)} ·{" "}
                <strong>Saldo {sol.format(deuda.data.saldo)}</strong>
                {" · "}Créditos {sol.format(deuda.data.credito_devoluciones)}
                {" · "}Saldo a favor {sol.format(deuda.data.saldo_favor)}
              </p>
              {pagos.data.some((pago) => pago.id === filtros.pago) && (
                <p role="status">Pago registrado.</p>
              )}
              {pagos.data.length > 0 && (
                <ul className="space-y-2">
                  {pagos.data.map((pago) => (
                    <li key={pago.id}>
                      {sol.format(pago.importe)} ·{" "}
                      {mediosCobro[pago.medio as keyof typeof mediosCobro]} ·{" "}
                      {dateTime.format(new Date(pago.registrado_en))}
                      {pago.referencia && ` · ${pago.referencia}`}
                    </li>
                  ))}
                </ul>
              )}
              {deuda.data.saldo > 0 && (
                <FormularioPagoProveedor
                  key={deuda.data.pagado}
                  compra={id.data}
                  solicitud={randomUUID()}
                  saldo={Number(deuda.data.saldo)}
                />
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}

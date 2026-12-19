import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import {
  nombresMedio,
  numeroVenta,
  rolesRegistrarCobro,
  rolesVentas,
} from "@/lib/sistema/ventas";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import { leerComprobantesPermitidos } from "@/lib/sistema/comprobantes-regimen";
import { FormularioCobro } from "../formularios";
import {
  AccionComprobante,
  AccionNotaCredito,
  PrepararComprobante,
  PrepararNotaCredito,
} from "./comprobante";
import { tiposNotaCredito } from "@/lib/sistema/cpe/pse";
import { FormularioAnulacionMostrador } from "../mostrador/formulario";
import { AdelantosVenta } from "../adelantos/adelantos-venta";
import { MonedaVenta } from "../moneda/moneda-venta";
import { usd } from "@/lib/sistema/moneda";
import { CondicionPago } from "./condicion-pago";
import { ArchivosFiscales } from "./archivos-fiscales";
import { AccionBaja, PrepararBaja } from "./baja";
import { CorreoComprobante } from "./correo-comprobante";
import { configCorreo } from "@/lib/sistema/correo-cotizacion";
import { TrazabilidadDevolucionTaller } from "./trazabilidad-devolucion";
import { ArchivosManuales } from "./emision-manual";
import { SeccionManual } from "./seccion-manual";
import { bucketFiscal } from "@/lib/sistema/cpe/archivo-fiscal";
import {
  emisionManual,
  leerModoEmision,
  seriesManuales,
} from "@/lib/sistema/emision-manual";

/** AAAA-MM-DD de hoy en Lima, desplazado en días. */
function diaLima(dias: number) {
  const hoy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
  const fecha = new Date(hoy + "T12:00:00Z");
  fecha.setUTCDate(fecha.getUTCDate() + dias);
  return fecha.toISOString().slice(0, 10);
}
const fechaCorta = (dia: string) => dia.split("-").reverse().join("/");

const estadosCpe: Record<string, string> = {
  preparado: "Preparado",
  enviando: "Enviando",
  pendiente: "Pendiente de SUNAT",
  incierto: "Por confirmar",
  aceptado: "Aceptado por SUNAT",
  rechazado: "Rechazado",
  anulado: "Dado de baja ante SUNAT",
};

/** Días que quedan para comunicar la baja (7 calendario desde la emisión, hora de Lima). */
function diasParaBaja(fechaEmision: string) {
  const hoy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
  const dia = (f: string) => Date.parse(f + "T00:00:00Z") / 86_400_000;
  return 7 - (dia(hoy) - dia(fechaEmision));
}

export default async function Venta({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cobro?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !rolesVentas.includes(profile.rol)) notFound();

  const [cabecera, lineas, cobros, cpe, notaCredito, filtros, moneda] =
    await Promise.all([
      client
        .from("resumen_ventas_taller")
        .select("*")
        .eq("id", id.data)
        .maybeSingle(),
      client
        .from("ventas_taller_items")
        .select(
          "id,tipo,descripcion,cantidad,precio_unitario,subtotal,precio_con_igv,almacen",
        )
        .eq("venta_id", id.data)
        .order("orden"),
      client
        .from("ventas_taller_cobros")
        .select("id,importe,medio,referencia,registrado,moneda,importe_moneda")
        .eq("venta_id", id.data)
        .order("registrado", { ascending: false })
        .limit(50),
      client
        .from("cpe_ventas_erp")
        .select(
          "id,tipo,serie,numero,estado,pdf,ambiente,mensaje,proveedor,fecha_emision",
        )
        .eq("venta_id", id.data)
        .maybeSingle(),
      client
        .from("notas_credito_erp")
        .select(
          "id,serie,numero,estado,pdf,ambiente,mensaje,tipo_nota,motivo,proveedor",
        )
        .eq("venta_id", id.data)
        .maybeSingle(),
      searchParams,
      client
        .from("ventas_taller")
        .select("moneda,forma_pago,credito_vence")
        .eq("id", id.data)
        .maybeSingle(),
    ]);
  // Una venta en dólares se cobra con el formulario de moneda (PT-28.3).
  const enDolares = moneda.data?.moneda === "USD";
  // PT-09.4: contado por defecto; el crédito lo fija administración antes del comprobante.
  const credito = moneda.data?.forma_pago === "credito";
  const creditoVence: string | null = moneda.data?.credito_vence ?? null;
  const comprobante = cpe.data;
  const nota = notaCredito.data;
  // PT-14.2: última comunicación de baja. Consulta aparte: sin la migración 20261218110000
  // la tabla no existe y la pantalla no ofrece la baja.
  const consultaBaja = comprobante
    ? await client
        .from("bajas_cpe_erp")
        .select("estado,motivo,mensaje,ticket")
        .eq("venta_id", id.data)
        .order("creada", { ascending: false })
        .limit(1)
        .maybeSingle()
    : null;
  const bajaDisponible = !!consultaBaja && !consultaBaja.error;
  const ultimaBaja = bajaDisponible ? consultaBaja.data : null;
  const baja = ultimaBaja?.estado !== "rechazado" ? ultimaBaja : null;
  // PT-26.3: envío del comprobante aceptado por correo. Sin la migración 20261218150000 o sin
  // correo habilitado, la pantalla no lo ofrece.
  const consultaCorreo =
    comprobante?.estado === "aceptado" &&
    (profile.rol === "admin" || profile.rol === "caja") &&
    configCorreo(process.env)
      ? await client.rpc("estado_correo_comprobante_erp", { p_venta: id.data })
      : null;
  const correoComprobante = z
    .object({
      correo: z.string().nullable(),
      envios: z
        .array(z.object({ estado: z.string(), registrada: z.string() }))
        .max(10),
    })
    .safeParse(consultaCorreo?.data);
  const diasBaja = comprobante?.fecha_emision
    ? diasParaBaja(comprobante.fecha_emision)
    : -1;
  if (cabecera.error)
    return (
      <p role="alert" className="erp-notice">
        No se pudo consultar la venta.{" "}
        <Link className="underline" href="/sistema/ventas">
          Volver a ventas
        </Link>
      </p>
    );
  if (!cabecera.data) notFound();
  const venta = cabecera.data;
  const conexion = leerConfigCpe();
  // El régimen vigente decide qué comprobantes se ofrecen (PT-32.2); la base vuelve a validarlo.
  const permitidos = leerComprobantesPermitidos(
    profile.rol === "admin"
      ? (await client.rpc("comprobantes_permitidos_erp")).data
      : null,
  );
  // Con comprobante vigente, anular o devolver exige una nota de crédito aceptada.
  const fiscalLibre =
    !comprobante ||
    comprobante.estado === "rechazado" ||
    comprobante.estado === "anulado" ||
    nota?.estado === "aceptado";
  // PT-14.5: emisión manual en el portal de SUNAT. Sin la migración 20261219100000, modo es
  // null y la pantalla se comporta como antes (solo proveedor).
  const verFiscal = profile.rol === "admin" || profile.rol === "caja";
  const manual = comprobante?.proveedor === "manual";
  const [modo, porEmitir, archivosCpe, archivosNota] = await Promise.all([
    verFiscal ? leerModoEmision(client) : null,
    verFiscal && !comprobante
      ? client
          .from("emisiones_manuales_erp")
          .select("tipo,receptor,documento,direccion,creada")
          .eq("venta_id", id.data)
          .eq("estado", "pendiente")
          .maybeSingle()
      : null,
    verFiscal && manual
      ? client.storage.from(bucketFiscal).list(`cpe/${comprobante.id}`)
      : null,
    verFiscal && manual && nota
      ? client.storage.from(bucketFiscal).list(`nota/${nota.id}`)
      : null,
  ]);
  const preparada = emisionManual.safeParse(porEmitir?.data).data ?? null;
  const series = preparada
    ? seriesManuales.parse(
        (await client.rpc("numeracion_manual_erp", { p_tipo: preparada.tipo }))
          .data,
      )
    : [];
  const formatos = (r: typeof archivosCpe) =>
    ["pdf", "xml"].filter((f) => r?.data?.some((a) => a.name === f));
  const usaManual =
    manual || !!preparada || (!comprobante && modo?.modo === "manual");
  const textoEstado = (d: { estado: string; proveedor: string | null }) =>
    d.proveedor === "manual" && d.estado === "aceptado"
      ? "Emitido en SUNAT (registro manual)"
      : (estadosCpe[d.estado] ?? d.estado);
  const tieneParcial = Number(venta.ajuste_parcial ?? 0) > 0;
  const cobradoBruto = Number(venta.cobrado_bruto ?? venta.cobrado);
  const cobroConfirmado = cobros.data?.some(
    (cobro) => cobro.id === filtros.cobro,
  );

  return (
    <>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <h1>Venta {numeroVenta(venta.numero)}</h1>
      <p>
        {venta.cliente} · {venta.placa ?? "Mostrador"} ·{" "}
        {dateTime.format(new Date(venta.registrada))}
      </p>
      <div className="flex flex-wrap gap-3">
        {venta.visita_id && (
          <Link
            className="btn btn-outline"
            href={`/sistema/taller/visita/${venta.visita_id}`}
          >
            Ver visita y cotización
          </Link>
        )}
        {venta.cotizacion_id && (
          <Link
            className="btn btn-outline"
            href={`/sistema/cotizaciones/${venta.cotizacion_id}`}
          >
            Ver cotización
          </Link>
        )}
      </div>
      {!venta.anulada &&
        rolesRegistrarCobro.includes(profile.rol) &&
        !enDolares && (
          <Link
            className="btn btn-outline"
            href={"/sistema/ventas/" + id.data + "/devolucion-parcial"}
          >
            {tieneParcial
              ? "Historial de devolución parcial"
              : "Preparar devolución parcial"}
          </Link>
        )}
      {venta.visita_id && profile.rol === "admin" && (
        <TrazabilidadDevolucionTaller client={client} venta={id.data} />
      )}
      <section className="erp-panel erp-card" aria-labelledby="documentos">
        <h2 id="documentos">Documentos de la venta</h2>
        <ul className="space-y-3">
          <li className="flex flex-wrap items-center gap-3">
            <span className="font-semibold">Nota de venta interna</span>
            <a
              className="btn btn-outline"
              href={`/sistema/ventas/${id.data}/pdf?doc=nota&formato=a4`}
              target="_blank"
            >
              PDF A4
            </a>
            <a
              className="btn btn-outline"
              href={`/sistema/ventas/${id.data}/pdf?doc=nota&formato=ticket`}
              target="_blank"
            >
              Ticket 80 mm
            </a>
          </li>
          {comprobante && (
            <li className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">
                {comprobante.tipo === "factura" ? "Factura" : "Boleta"}{" "}
                {comprobante.serie}-{comprobante.numero} ·{" "}
                {textoEstado(comprobante)}
              </span>
              {manual && verFiscal && (
                <ArchivosManuales
                  venta={id.data}
                  tipo="cpe"
                  admin={profile.rol === "admin"}
                  guardados={formatos(archivosCpe)}
                />
              )}
              {comprobante.estado === "aceptado" &&
                comprobante.proveedor === "pse" &&
                ["admin", "caja"].includes(profile.rol) && (
                  <ArchivosFiscales
                    venta={id.data}
                    tipo="cpe"
                    admin={profile.rol === "admin"}
                  />
                )}
              {manual ? null : comprobante.pdf?.startsWith("https://") ? (
                <a
                  className="btn"
                  href={comprobante.pdf}
                  target="_blank"
                  rel="noreferrer"
                >
                  PDF del proveedor
                </a>
              ) : (
                <>
                  <a
                    className="btn btn-outline"
                    href={`/sistema/ventas/${id.data}/pdf?doc=${comprobante.tipo}&formato=a4`}
                    target="_blank"
                  >
                    Borrador A4
                  </a>
                  <a
                    className="btn btn-outline"
                    href={`/sistema/ventas/${id.data}/pdf?doc=${comprobante.tipo}&formato=ticket`}
                    target="_blank"
                  >
                    Borrador ticket
                  </a>
                </>
              )}
            </li>
          )}
          {preparada && (
            <li className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">
                {preparada.tipo === "factura" ? "Factura" : "Boleta"} por emitir
                en SUNAT
              </span>
              <a
                className="btn btn-outline"
                href={`/sistema/ventas/${id.data}/pdf?doc=${preparada.tipo}&formato=a4`}
                target="_blank"
              >
                Borrador A4
              </a>
              <a
                className="btn btn-outline"
                href={`/sistema/ventas/${id.data}/pdf?doc=${preparada.tipo}&formato=ticket`}
                target="_blank"
              >
                Borrador ticket
              </a>
            </li>
          )}
          {nota && (
            <li className="flex flex-wrap items-center gap-3">
              <span className="font-semibold">
                Nota de crédito {nota.serie}-{nota.numero} · {textoEstado(nota)}
              </span>
              {nota.proveedor === "manual" && verFiscal && (
                <ArchivosManuales
                  venta={id.data}
                  tipo="nota"
                  admin={profile.rol === "admin"}
                  guardados={formatos(archivosNota)}
                />
              )}
              {nota.estado === "aceptado" &&
                nota.proveedor === "pse" &&
                ["admin", "caja"].includes(profile.rol) && (
                  <ArchivosFiscales
                    venta={id.data}
                    tipo="nota"
                    admin={profile.rol === "admin"}
                  />
                )}
              {nota.pdf?.startsWith("https://") && (
                <a
                  className="btn"
                  href={nota.pdf}
                  target="_blank"
                  rel="noreferrer"
                >
                  PDF del proveedor
                </a>
              )}
            </li>
          )}
        </ul>
        <p className="erp-muted text-sm mt-3">
          La nota de venta es un documento interno sin validez tributaria. La
          boleta o factura con validez es la que emite SUNAT (en su portal o
          mediante el proveedor electrónico); mientras tanto se imprime como
          borrador.
        </p>
      </section>
      <section className="erp-panel erp-card" aria-labelledby="condicion">
        <h2 id="condicion">Condición de pago</h2>
        <p>
          <strong>{credito ? "Crédito" : "Contado"}</strong>
          {credito &&
            creditoVence &&
            ` · el cliente paga el saldo hasta el ${fechaCorta(creditoVence)}`}
        </p>
        {profile.rol === "admin" &&
          !venta.anulada &&
          !comprobante &&
          !preparada && (
            <>
              <p className="erp-muted">
                El taller vende al contado. Usa crédito solo si administración
                lo autoriza: se emite con factura, el saldo queda en cuentas por
                cobrar y entregar el vehículo con saldo necesita la autorización
                de saldo.
              </p>
              <CondicionPago
                venta={id.data}
                forma={credito ? "credito" : "contado"}
                vence={creditoVence}
                minimo={diaLima(1)}
                maximo={diaLima(365)}
              />
            </>
          )}
      </section>
      {profile.rol === "admin" && (
        <section className="erp-panel erp-card" aria-labelledby="cpe">
          <h2 id="cpe">Comprobante electrónico (SUNAT)</h2>
          {usaManual ? (
            <SeccionManual
              venta={id.data}
              cliente={venta.cliente}
              documento={venta.documento}
              anulada={!!venta.anulada}
              saldo={Number(venta.saldo)}
              credito={credito}
              permitidos={permitidos}
              preparada={preparada}
              comprobante={manual ? comprobante : null}
              tieneNota={!!nota}
              lineas={lineas.data ?? []}
              totales={venta}
              hoy={diaLima(0)}
              series={series}
              correo={
                correoComprobante.success &&
                formatos(archivosCpe).includes("pdf") ? (
                  <CorreoComprobante
                    venta={id.data}
                    correo={correoComprobante.data.correo}
                    envios={correoComprobante.data.envios}
                  />
                ) : null
              }
            />
          ) : !conexion.listo ? (
            <p className="erp-muted">
              La emisión electrónica aún no está configurada.{" "}
              <Link
                className="underline"
                href="/sistema/configuracion/facturacion"
              >
                Ver guía de conexión
              </Link>
              .
            </p>
          ) : !comprobante ? (
            venta.anulada ? (
              <p className="erp-muted">Una venta anulada no se factura.</p>
            ) : Number(venta.saldo) > 0 && !credito ? (
              <p className="erp-muted">
                Registra el cobro completo antes de emitir la boleta o factura,
                o, si administración autoriza crédito, cambia la condición de
                pago.
              </p>
            ) : (
              <>
                <p className="erp-muted">
                  Ambiente de {conexion.config.ambiente}
                  {conexion.config.proveedor === "simulado" &&
                    " · modo simulado, sin validez tributaria"}
                  . Al pasar a facturar, el sistema asigna la serie y el número
                  que sigue; con la aceptación de SUNAT la venta entra en
                  Declaración.
                </p>
                <PrepararComprobante
                  venta={id.data}
                  cliente={venta.cliente}
                  documento={venta.documento}
                  permitidos={permitidos}
                  credito={credito}
                />
              </>
            )
          ) : (
            <>
              <p>
                <strong>
                  {comprobante.tipo === "factura" ? "Factura" : "Boleta"}{" "}
                  {comprobante.serie}-{comprobante.numero}
                </strong>{" "}
                · {estadosCpe[comprobante.estado] ?? comprobante.estado} ·
                ambiente de {comprobante.ambiente}
              </p>
              {comprobante.mensaje && (
                <p className="erp-muted text-sm">{comprobante.mensaje}</p>
              )}
              {comprobante.estado === "preparado" && (
                <AccionComprobante venta={id.data} accion="emitir" />
              )}
              {["enviando", "pendiente", "incierto"].includes(
                comprobante.estado,
              ) && <AccionComprobante venta={id.data} accion="consultar" />}
              {comprobante.estado === "aceptado" &&
                !venta.anulada &&
                correoComprobante.success && (
                  <CorreoComprobante
                    venta={id.data}
                    correo={correoComprobante.data.correo}
                    envios={correoComprobante.data.envios}
                  />
                )}
              {comprobante.estado === "aceptado" &&
                !venta.anulada &&
                (nota ? (
                  <div className="mt-4">
                    <p>
                      <strong>
                        Nota de crédito {nota.serie}-{nota.numero}
                      </strong>{" "}
                      · {estadosCpe[nota.estado] ?? nota.estado} ·{" "}
                      {tiposNotaCredito[
                        nota.tipo_nota as keyof typeof tiposNotaCredito
                      ] ?? nota.tipo_nota}
                    </p>
                    <p className="erp-muted text-sm">{nota.motivo}</p>
                    {nota.mensaje && (
                      <p className="erp-muted text-sm">{nota.mensaje}</p>
                    )}
                    {nota.estado === "preparado" && (
                      <AccionNotaCredito venta={id.data} accion="emitir" />
                    )}
                    {["enviando", "pendiente", "incierto"].includes(
                      nota.estado,
                    ) && (
                      <AccionNotaCredito venta={id.data} accion="consultar" />
                    )}
                    {nota.estado === "aceptado" && (
                      <p role="status">
                        SUNAT aceptó la nota. Registra la devolución del dinero
                        o anula la venta para regresar los repuestos al almacén.
                      </p>
                    )}
                  </div>
                ) : baja ? (
                  <div className="mt-4">
                    <p>
                      <strong>Comunicación de baja</strong> ·{" "}
                      {estadosCpe[baja.estado] ?? baja.estado}
                      {baja.ticket ? ` · ticket ${baja.ticket}` : ""}
                    </p>
                    <p className="erp-muted text-sm">{baja.motivo}</p>
                    {baja.mensaje && (
                      <p className="erp-muted text-sm">{baja.mensaje}</p>
                    )}
                    {baja.estado === "preparado" && (
                      <AccionBaja venta={id.data} accion="emitir" />
                    )}
                    {["enviando", "pendiente", "incierto"].includes(
                      baja.estado,
                    ) && <AccionBaja venta={id.data} accion="consultar" />}
                  </div>
                ) : comprobante.tipo === "factura" &&
                  !permitidos.permitidos.includes("factura") ? (
                  <p className="erp-notice" role="status">
                    Con Nuevo RUS no se emiten notas de crédito de facturas.
                    Consulta al contador cómo corregir esta factura.
                  </p>
                ) : (
                  <>
                    {ultimaBaja?.estado === "rechazado" && (
                      <p className="erp-muted text-sm">
                        La última baja fue rechazada: {ultimaBaja.mensaje}
                      </p>
                    )}
                    <PrepararNotaCredito venta={id.data} />
                    {bajaDisponible && diasBaja >= 0 && (
                      <PrepararBaja venta={id.data} diasRestantes={diasBaja} />
                    )}
                  </>
                ))}
              {comprobante.estado === "anulado" && (
                <p role="status">
                  SUNAT aceptó la baja del comprobante
                  {ultimaBaja?.ticket ? ` (ticket ${ultimaBaja.ticket})` : ""}.
                  {!venta.anulada &&
                    " Anula la venta para regresar los repuestos al almacén y devolver el dinero."}
                </p>
              )}
            </>
          )}
        </section>
      )}
      {venta.anulada && (
        <p className="erp-notice" role="status">
          Venta anulada · {venta.motivo_anulacion}
        </p>
      )}
      <section className="erp-panel erp-card">
        <h2>Detalle de venta</h2>
        {lineas.error ? (
          <p role="alert">No se pudieron consultar las líneas.</p>
        ) : (
          <ul className="space-y-2">
            {lineas.data?.map((linea) => (
              <li key={linea.id}>
                <strong>{linea.descripcion}</strong>
                <p>
                  {linea.tipo === "repuesto" ? "Repuesto" : "Servicio"} ·{" "}
                  {linea.cantidad} ×{" "}
                  {sol.format(linea.precio_con_igv ?? linea.precio_unitario)}
                  {linea.precio_con_igv != null
                    ? ` con IGV · ${linea.almacen}`
                    : ` · ${sol.format(linea.subtotal)}`}
                </p>
              </li>
            ))}
          </ul>
        )}
        <p>
          Subtotal {sol.format(venta.subtotal)} · IGV {sol.format(venta.igv)} ·{" "}
          <strong>Total original {sol.format(venta.total)}</strong>
          {Number(venta.ajuste_parcial ?? 0) > 0 && (
            <span>
              {" "}
              · Ajuste {sol.format(venta.ajuste_parcial ?? 0)} · Neto{" "}
              {sol.format(venta.total_neto ?? venta.total)} · Reembolso{" "}
              {sol.format(venta.reembolso_parcial ?? 0)}
            </span>
          )}
        </p>
      </section>
      {!venta.anulada && !fiscalLibre && profile.rol === "admin" && (
        <p className="erp-muted">
          Para anular o devolver esta venta, emite primero una nota de crédito y
          espera a que SUNAT la acepte.
        </p>
      )}
      {profile.rol === "admin" &&
        !venta.anulada &&
        fiscalLibre &&
        !tieneParcial &&
        cobradoBruto === 0 && <FormularioAnulacionMostrador venta={id.data} />}
      {(venta.devolucion_id ||
        (rolesRegistrarCobro.includes(profile.rol) &&
          !venta.anulada &&
          fiscalLibre &&
          !tieneParcial &&
          cobradoBruto > 0)) && (
        <p>
          <Link
            className="btn btn-outline"
            href={`/sistema/ventas/${id.data}/devolucion`}
          >
            {venta.devolucion_id
              ? "Ver devolución"
              : "Registrar devolución y anular"}
          </Link>
        </p>
      )}
      <section id="cobros" className="erp-panel erp-card">
        <h2>Cobros</h2>
        <p>
          Registrado {sol.format(venta.cobrado)} ·{" "}
          <strong>Saldo {sol.format(venta.saldo)}</strong>
        </p>
        {cobroConfirmado && <p role="status">Cobro registrado.</p>}
        {cobros.error ? (
          <p role="alert">No se pudo cargar el historial de cobros.</p>
        ) : cobros.data?.length ? (
          <ul className="space-y-2">
            {cobros.data.map((cobro) => (
              <li key={cobro.id}>
                {sol.format(cobro.importe)} ·{" "}
                {nombresMedio[cobro.medio] ?? cobro.medio} ·{" "}
                {dateTime.format(new Date(cobro.registrado))}
                {cobro.moneda === "USD" && cobro.importe_moneda && (
                  <span> · recibido {usd.format(cobro.importe_moneda)}</span>
                )}
                {cobro.moneda === "PEN" && cobro.importe_moneda && (
                  <span> · recibido {sol.format(cobro.importe_moneda)}</span>
                )}
                {cobro.referencia && <span> · {cobro.referencia}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin cobros registrados.</p>
        )}
        {venta.saldo > 0 && !venta.anulada && !tieneParcial && (
          <AdelantosVenta
            client={client}
            venta={id.data}
            puedeAplicar={rolesRegistrarCobro.includes(profile.rol)}
          />
        )}
        {rolesRegistrarCobro.includes(profile.rol) &&
          venta.saldo > 0 &&
          !enDolares &&
          !moneda.error &&
          !cobros.error && (
            <FormularioCobro
              key={venta.cobrado}
              venta={id.data}
              intento={randomUUID()}
              saldo={Number(venta.saldo)}
            />
          )}
      </section>
      {!cobros.error && !tieneParcial && (
        <MonedaVenta
          client={client}
          venta={id.data}
          rol={profile.rol}
          saldo={Number(venta.saldo)}
          conCobros={Boolean(cobros.data?.length)}
          conComprobante={Boolean(comprobante)}
        />
      )}
    </>
  );
}

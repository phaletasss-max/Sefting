import { AvisoCorte } from "@/components/sistema/aviso-corte";
import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Plus } from "lucide-react";
import { z } from "zod";
import { Desplegable, FilaEditable } from "@/components/sistema/desplegable";
import { TablaDatos } from "@/components/sistema/tabla-datos";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { ConciliacionProveedor } from "./conciliacion-proveedor";
import { reporteCxp, reporteCxpCuadra } from "@/lib/sistema/reportes-finanzas";
import {
  FormularioAnularCxp,
  FormularioCxpManual,
  FormularioPagoCxp,
} from "./formularios";

const fechaLima = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Lima",
  dateStyle: "short",
});

export default async function CuentasPorPagar({
  searchParams,
}: {
  searchParams: Promise<{
    pagina?: string;
    estado?: string;
    registrada?: string;
    pagada?: string;
    anulada?: string;
  }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol)) notFound();
  const filtros = await searchParams;
  const pagina = z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .catch(1)
    .parse(filtros.pagina);
  const estado = filtros.estado === "todas" ? "todas" : "pendientes";
  const desde = (pagina - 1) * 30;
  const consulta = client
    .from("resumen_cxp_erp")
    .select(
      "id,numero,proveedor_nombre,total,pagado,saldo,credito_devoluciones,saldo_favor,vence,recibida_en,referencia_proveedor",
    );
  const { data, error } = await (
    estado === "pendientes" ? consulta.or("saldo.gt.0,saldo_favor.gt.0") : consulta
  )
    .order("vence", { nullsFirst: false })
    .order("recibida_en", { ascending: false })
    .order("numero", { ascending: false })
    .range(desde, desde + 30);
  const admin = profile.rol === "admin";
  const consultaManual = client
    .from("resumen_cxp_manual_erp")
    .select(
      "id,numero,acreedor,concepto,documento,emitida,vence,total,pagado,saldo,anulada,motivo_anulacion",
      { count: "exact" },
    );
  const [manuales, proveedores, reporte] = await Promise.all([
    (estado === "pendientes" ? consultaManual.gt("saldo", 0) : consultaManual)
      .order("vence")
      .order("numero", { ascending: false })
      .limit(100),
    admin
      ? client
          .from("proveedores_erp")
          .select("id,nombre")
          .order("nombre")
          .order("id")
      : Promise.resolve({ data: [], error: null }),
    client.rpc("reporte_cxp_erp",{p_estado:estado}),
  ]);
  const parsed=reporteCxp.safeParse(reporte.data);
  const resumen=!reporte.error&&parsed.success&&reporteCxpCuadra(parsed.data)?parsed.data:null;
  const hoy = fechaLima.format(new Date());
  const solicitud = randomUUID();
  const avisoManual = filtros.registrada
    ? "Cuenta por pagar registrada."
    : filtros.pagada
      ? "Pago registrado."
      : filtros.anulada
        ? "Cuenta por pagar anulada."
        : "";
  return (
    <>
      <header className="erp-section-header">
        <h1>Cuentas por pagar</h1>
        {profile.rol === "admin" && (
          <Link href="/sistema/compras" className="btn btn-outline">
            Ver compras
          </Link>
        )}
        {admin && (
          <Link href="/sistema/cxp/xml" className="btn">
            Leer factura XML
          </Link>
        )}
        <a
          className="btn btn-outline"
          href={"/sistema/cxp/exportar?estado=" + estado}
        >
          Exportar a Excel
        </a>
        <a className="btn btn-outline" href={"/sistema/cxp/exportar?estado=" + estado + "&formato=pdf"}>Exportar PDF</a>
      </header>
      {resumen ? <section className="erp-panel erp-card">
        <h2>Resumen consolidado de las cuentas seleccionadas</h2>
        <p>Saldo pendiente <strong>{sol.format(resumen.saldo_total)}</strong> · Vencido {sol.format(resumen.saldo_vencido)}</p>
        <p>Compras {sol.format(resumen.saldo_compras)} · Manuales {sol.format(resumen.saldo_manual)}</p>
        <p>Créditos confirmados {sol.format(resumen.credito_total)} · Saldo a favor {sol.format(resumen.saldo_favor)} (sin compensar)</p>
      </section> : <p role="alert">No se pudo conciliar el resumen de CxP.</p>}
      <nav className="flex flex-wrap gap-3" aria-label="Estado de las cuentas">
        <Link
          aria-current={estado === "pendientes" ? "page" : undefined}
          href="/sistema/cxp"
          className="underline"
        >
          Pendientes y saldos a favor
        </Link>
        <Link
          aria-current={estado === "todas" ? "page" : undefined}
          href="/sistema/cxp?estado=todas"
          className="underline"
        >
          Todas
        </Link>
      </nav>
      <section className="erp-panel erp-card">
        {error ? (
          <p role="alert">No se pudieron consultar las cuentas por pagar.</p>
        ) : data.length ? (
          <ul className="space-y-3">
            {data.slice(0, 30).map((cuenta) => (
              <li key={cuenta.id}>
                <Link
                  href={`/sistema/compras/${cuenta.id}#pagos`}
                  className="underline font-semibold"
                >
                  OC-{cuenta.numero} · {cuenta.proveedor_nombre}
                </Link>
                <p>
                  {cuenta.referencia_proveedor ??
                    dateTime.format(new Date(cuenta.recibida_en))}{" "}
                  · Total {sol.format(cuenta.total)} · Pagado{" "}
                  {sol.format(cuenta.pagado)} ·{" "}
                  <strong>Saldo {sol.format(cuenta.saldo)}</strong> · Crédito {sol.format(cuenta.credito_devoluciones)} · A favor {sol.format(cuenta.saldo_favor)}
                </p>
                {cuenta.vence && (
                  <p>
                    {cuenta.saldo > 0 && cuenta.vence < hoy
                      ? "Vencida desde"
                      : "Vencimiento"}{" "}
                    {cuenta.vence}
                  </p>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin cuentas en esta página.</p>
        )}
        {!error && (pagina > 1 || data.length > 30) && (
          <nav
            aria-label="Páginas de cuentas"
            className="flex flex-wrap gap-3 mt-4"
          >
            {pagina > 1 && (
              <Link
                className="btn btn-outline"
                href={`/sistema/cxp?estado=${estado}&pagina=${pagina - 1}`}
              >
                Anterior
              </Link>
            )}
            {data.length > 30 && (
              <Link
                className="btn btn-outline"
                href={`/sistema/cxp?estado=${estado}&pagina=${pagina + 1}`}
              >
                Siguiente
              </Link>
            )}
          </nav>
        )}
      </section>
      {resumen && resumen.filas.length > 0 && (
        <section className="erp-panel erp-card">
          <h2>Todas en una tabla</h2>
          <TablaDatos
            id="cuentas-por-pagar"
            titulo="Cuentas por pagar"
            archivo={`sefting-cuentas-por-pagar-${hoy}`}
            columnas={[
              { id: "referencia", titulo: "Cuenta", enlace: "ruta" },
              { id: "acreedor", titulo: "Acreedor", ancho: 36 },
              { id: "concepto", titulo: "Concepto", ancho: 36 },
              { id: "origen", titulo: "Origen", tipo: "opcion" },
              { id: "fecha", titulo: "Fecha", tipo: "fecha", oculta: true },
              { id: "vence", titulo: "Vence", tipo: "fecha" },
              { id: "total", titulo: "Total", tipo: "dinero", total: true },
              { id: "pagado", titulo: "Pagado", tipo: "dinero", total: true },
              { id: "saldo", titulo: "Saldo", tipo: "dinero", total: true },
            ]}
            filas={resumen.filas.map((f) => ({
              referencia: f.referencia,
              acreedor: f.acreedor,
              concepto: f.concepto,
              origen: f.anulada
                ? "Anulada"
                : f.origen === "compra"
                  ? "Compra"
                  : "Sin compra",
              fecha: f.fecha,
              vence: f.vence,
              total: f.total,
              pagado: f.pagado,
              saldo: f.saldo,
              ruta: f.origen === "compra" ? `/sistema/compras/${f.id}#pagos` : null,
            }))}
          />
          {resumen.cantidad > resumen.filas.length && (
            <p className="erp-muted text-sm">
              Se muestran las primeras {resumen.filas.length} de{" "}
              {resumen.cantidad}.
            </p>
          )}
        </section>
      )}
      {admin && <ConciliacionProveedor client={client} />}
      <section className="erp-panel erp-card" id="manuales">
        <h2>Cuentas sin compra</h2>
        <p className="erp-muted text-sm">
          Servicios, alquileres y otras deudas que no vienen de una orden de
          compra.
        </p>
        {avisoManual && <p role="status">{avisoManual}</p>}
        {admin && (
          <Desplegable
            key={solicitud}
            primario
            etiqueta={
              <>
                <Plus size={18} aria-hidden="true" />
                Nueva cuenta por pagar
              </>
            }
            etiquetaAbierta="Cancelar"
          >
            {proveedores.error ? (
              <p role="alert">No se pudieron cargar los proveedores.</p>
            ) : (
              <FormularioCxpManual
                solicitud={solicitud}
                proveedores={proveedores.data ?? []}
                hoy={hoy}
              />
            )}
          </Desplegable>
        )}
        <AvisoCorte
          total={manuales.count}
          mostrados={manuales.data?.length ?? 0}
          detalle="Se muestran primero las que vencen antes."
        />
        {manuales.error ? (
          <p role="alert">
            No se pudieron consultar las cuentas sin compra. Si el error
            continúa, revisa en Diagnóstico que las migraciones estén aplicadas.
          </p>
        ) : manuales.data.length ? (
          <ul className="erp-filas">
            {manuales.data.map((cuenta) => (
              <li key={cuenta.id}>
                <FilaEditable
                  etiqueta={
                    !cuenta.anulada && (cuenta.saldo > 0 || admin)
                      ? "Pagar o anular"
                      : "Ver detalle"
                  }
                  datos={
                    <>
                      <span className="font-semibold">
                        CP-{cuenta.numero} · {cuenta.acreedor}
                      </span>
                      <span className="erp-muted text-sm block">
                        {cuenta.concepto}
                        {cuenta.documento && ` · ${cuenta.documento}`} · Total{" "}
                        {sol.format(cuenta.total)} · Pagado{" "}
                        {sol.format(cuenta.pagado)}
                      </span>
                      <span className="text-sm block">
                        {cuenta.anulada ? (
                          `Anulada · ${cuenta.motivo_anulacion}`
                        ) : (
                          <>
                            <strong>Saldo {sol.format(cuenta.saldo)}</strong> ·{" "}
                            {cuenta.saldo > 0 && cuenta.vence < hoy
                              ? "Vencida desde"
                              : "Vence"}{" "}
                            {cuenta.vence}
                          </>
                        )}
                      </span>
                    </>
                  }
                >
                  <p>Emitida el {cuenta.emitida}.</p>
                  {!cuenta.anulada && cuenta.saldo > 0 && (
                    <FormularioPagoCxp
                      key={cuenta.pagado}
                      cxp={cuenta.id}
                      solicitud={randomUUID()}
                      saldo={Number(cuenta.saldo)}
                    />
                  )}
                  {admin && !cuenta.anulada && cuenta.pagado === 0 && (
                    <FormularioAnularCxp cxp={cuenta.id} />
                  )}
                </FilaEditable>
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {estado === "pendientes"
              ? "Sin cuentas sin compra pendientes."
              : "Aún no hay cuentas sin compra."}
          </p>
        )}
      </section>
    </>
  );
}

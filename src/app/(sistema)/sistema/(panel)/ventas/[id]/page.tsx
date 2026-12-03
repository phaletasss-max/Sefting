import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import {
  mediosCobro,
  numeroVenta,
  rolesRegistrarCobro,
  rolesVentas,
} from "@/lib/sistema/ventas";
import { FormularioCobro } from "../formularios";
import { FormularioAnulacionMostrador } from "../mostrador/formulario";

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

  const [cabecera, lineas, cobros, filtros] = await Promise.all([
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
      .select("id,importe,medio,referencia,registrado")
      .eq("venta_id", id.data)
      .order("registrado", { ascending: false })
      .limit(50),
    searchParams,
  ]);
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
        <a className="btn btn-outline" href={`/sistema/ventas/${id.data}/nota`}>
          Descargar nota de venta
        </a>
      </div>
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
          <strong>Total {sol.format(venta.total)}</strong>
        </p>
      </section>
      {profile.rol === "admin" &&
        !venta.visita_id &&
        !venta.anulada &&
        Number(venta.cobrado) === 0 && (
          <FormularioAnulacionMostrador venta={id.data} />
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
                {mediosCobro[cobro.medio as keyof typeof mediosCobro]} ·{" "}
                {dateTime.format(new Date(cobro.registrado))}
                {cobro.referencia && <span> · {cobro.referencia}</span>}
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin cobros registrados.</p>
        )}
        {rolesRegistrarCobro.includes(profile.rol) &&
          venta.saldo > 0 &&
          !cobros.error && (
            <FormularioCobro
              key={venta.cobrado}
              venta={id.data}
              intento={randomUUID()}
              saldo={Number(venta.saldo)}
            />
          )}
      </section>
    </>
  );
}

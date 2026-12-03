import { randomUUID } from "node:crypto";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";
import { mediosCobro } from "@/lib/sistema/ventas";
import { FormularioPagoProveedor, FormularioRecepcion } from "../formularios";

export default async function Orden({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ pago?: string; recibida?: string }>;
}) {
  const { client, profile } = await requireAccess();
  const id = z.uuid().safeParse((await params).id);
  if (!id.success || !["admin", "caja"].includes(profile.rol)) notFound();
  const [cabecera, lineas, deuda, pagos, filtros] = await Promise.all([
    client
      .from("compras_erp")
      .select(
        "id,numero,proveedor_nombre,total,creada_en,recibida_en,vence,referencia_proveedor",
      )
      .eq("id", id.data)
      .maybeSingle(),
    client
      .from("lineas_compra_erp")
      .select("id,producto_nombre,almacen,cantidad,costo_unitario,subtotal")
      .eq("compra_id", id.data)
      .order("orden"),
    client
      .from("resumen_cxp_erp")
      .select("pagado,saldo")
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
        {orden.recibida_en ? (
          <p role={filtros.recibida === "1" ? "status" : undefined}>
            Recibida el {dateTime.format(new Date(orden.recibida_en))}
            {orden.referencia_proveedor && ` · ${orden.referencia_proveedor}`}
            {orden.vence && ` · Vence ${orden.vence}`}
          </p>
        ) : profile.rol === "admin" &&
          !lineas.error &&
          lineas.data.length > 0 ? (
          <>
            <p>
              Confirma cuando hayan ingresado todos los productos de la orden.
            </p>
            <FormularioRecepcion compra={id.data} />
          </>
        ) : (
          <p>Pendiente de recepción.</p>
        )}
      </section>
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

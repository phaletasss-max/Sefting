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
import { type CobroParaDevolver, FormularioDevolucion } from "./formulario";

export default async function DevolucionMostrador({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { client, profile } = await requireAccess();
  const ventaId = z.uuid().safeParse((await params).id);
  if (!ventaId.success || !rolesVentas.includes(profile.rol)) notFound();
  const enlaceVenta = `/sistema/ventas/${ventaId.data}`;
  const { data: venta, error } = await client
    .from("resumen_ventas_taller")
    .select("numero,visita_id,cobrado,saldo,anulada,devolucion_id")
    .eq("id", ventaId.data)
    .maybeSingle();
  if (error)
    return (
      <p className="erp-notice" role="alert">
        No se pudo consultar la venta.{" "}
        <Link href={enlaceVenta} className="underline">
          Volver a la venta
        </Link>
      </p>
    );
  if (
    !venta ||
    venta.visita_id ||
    (!venta.devolucion_id && !rolesRegistrarCobro.includes(profile.rol))
  )
    notFound();

  if (venta.devolucion_id) {
    const [devolucion, partidas] = await Promise.all([
      client
        .from("devoluciones_mostrador")
        .select("importe,motivo,registrada,movimiento_caja_id")
        .eq("id", venta.devolucion_id)
        .single(),
      client
        .from("devoluciones_mostrador_cobros")
        .select("id,medio,importe,referencia")
        .eq("devolucion_id", venta.devolucion_id)
        .order("id"),
    ]);
    return (
      <>
        <Link href={enlaceVenta} className="underline">
          Volver a la venta
        </Link>
        <h1>Devolución de {numeroVenta(venta.numero)}</h1>
        {devolucion.error || partidas.error ? (
          <p role="alert" className="erp-notice">
            No se pudo consultar el detalle de la devolución.
          </p>
        ) : (
          <section className="erp-panel erp-card">
            <h2>Devolución registrada</h2>
            <p>
              {sol.format(devolucion.data.importe)} ·{" "}
              {dateTime.format(new Date(devolucion.data.registrada))}
            </p>
            <p>{devolucion.data.motivo}</p>
            <ul className="space-y-2">
              {partidas.data.map((partida) => (
                <li key={partida.id}>
                  {mediosCobro[partida.medio as keyof typeof mediosCobro]} ·{" "}
                  {sol.format(partida.importe)}
                  {partida.referencia ? ` · ${partida.referencia}` : ""}
                </li>
              ))}
            </ul>
            {devolucion.data.movimiento_caja_id && (
              <p>El reembolso en efectivo quedó registrado en caja.</p>
            )}
          </section>
        )}
      </>
    );
  }

  if (venta.anulada || Number(venta.cobrado) <= 0) notFound();
  const cobros = await client
    .from("ventas_taller_cobros")
    .select("id,medio,importe,referencia", { count: "exact" })
    .eq("venta_id", ventaId.data)
    .order("registrado")
    .order("id");

  return (
    <>
      <Link href={enlaceVenta} className="underline">
        Volver a la venta
      </Link>
      <h1>Devolución de {numeroVenta(venta.numero)}</h1>
      <section className="erp-panel erp-card">
        {cobros.error ||
        !cobros.data.length ||
        cobros.data.length !== cobros.count ? (
          <p role="alert" className="erp-notice">
            No se pudo cargar el detalle completo de los cobros.
          </p>
        ) : (
          <FormularioDevolucion
            venta={ventaId.data}
            cobros={cobros.data as CobroParaDevolver[]}
            importe={Number(venta.cobrado)}
            saldo={Number(venta.saldo)}
          />
        )}
      </section>
    </>
  );
}

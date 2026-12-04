import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { sol } from "@/lib/sistema/taller";
import { rolesRegistrarVenta } from "@/lib/sistema/ventas";
import { FormularioVenta } from "../formularios";

export default async function NuevaVenta({
  searchParams,
}: {
  searchParams: Promise<{ visita?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!rolesRegistrarVenta.includes(profile.rol)) notFound();
  const visita = z.uuid().safeParse((await searchParams).visita);
  if (!visita.success) redirect("/sistema/ventas");
  const [existente, cotizacion] = await Promise.all([
    client
      .from("ventas_taller")
      .select("id")
      .eq("visita_id", visita.data)
      .is("anulada", null)
      .maybeSingle(),
    client
      .from("cotizaciones_para_venta")
      .select("descripcion,subtotal,total,placa,cliente")
      .eq("visita_id", visita.data)
      .maybeSingle(),
  ]);
  if (existente.data) redirect(`/sistema/ventas/${existente.data.id}`);
  const datos = cotizacion.data;

  return (
    <>
      <Link className="underline" href="/sistema/ventas">
        Volver a ventas
      </Link>
      <h1>Registrar venta</h1>
      {existente.error || cotizacion.error ? (
        <p role="alert" className="erp-notice">
          No se pudo consultar la cotización.
        </p>
      ) : datos ? (
        <section className="erp-panel erp-card">
          <h2>
            {datos.cliente} · {datos.placa}
          </h2>
          <p>
            Subtotal aprobado {sol.format(datos.subtotal)} · Total con IGV{" "}
            {sol.format(datos.total)}
          </p>
          <p className="erp-muted">
            El detalle debe sumar el subtotal aprobado. Los repuestos de
            inventario se descuentan del almacén elegido al registrar la venta.
          </p>
          <FormularioVenta
            visita={visita.data}
            descripcion={datos.descripcion}
            subtotal={Number(datos.subtotal)}
          />
        </section>
      ) : (
        <p className="erp-notice">
          Confirma que la cotización esté aprobada y tenga un importe mayor a
          cero.
        </p>
      )}
    </>
  );
}

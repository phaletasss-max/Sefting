import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { QuoteEditor } from "../editor";
import type { QuoteLine } from "../types";
export default async function NewQuote({
  searchParams,
}: {
  searchParams: Promise<{ visita?: string; padre?: string; error?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor"].includes(profile.rol)) notFound();
  const p = await searchParams;
  const v = z.uuid().safeParse(p.visita);
  if (!v.success) {
    const visits = await client
      .from("visitas")
      .select("id,estado,vehiculo:vehiculos(placa)")
      .in("estado", ["ingresado", "cotizado", "aprobado"])
      .order("ingreso", { ascending: false })
      .limit(100);
    return (
      <>
        <Link className="underline" href="/sistema/cotizaciones">
          Volver a cotizaciones
        </Link>
        <h1>Nueva cotización</h1>
        <section className="erp-panel erp-card">
          {visits.data?.map((r) => {
            const x = r.vehiculo as
              { placa: string } | { placa: string }[] | null;
            return (
              <p key={r.id}>
                <Link
                  className="underline"
                  href={"/sistema/cotizaciones/nueva?visita=" + r.id}
                >
                  {(Array.isArray(x) ? x[0]?.placa : x?.placa) ?? r.id} ·{" "}
                  {r.estado}
                </Link>
              </p>
            );
          })}
          {visits.error ? (
            <p role="alert">No se pudieron consultar las visitas.</p>
          ) : !visits.data.length ? (
            <>
              <h2>Registra el ingreso del vehículo</h2>
              <p>
                Busca la placa o registra un vehículo nuevo. Al guardar su
                ingreso podrás continuar con la cotización.
              </p>
            </>
          ) : (
            <p>
              Si el vehículo todavía no tiene una visita, registra primero su
              ingreso.
            </p>
          )}
          <Link className="btn mt-3" href="/sistema/taller?cotizar=1#vehiculos">
            Buscar o registrar vehículo
          </Link>
        </section>
      </>
    );
  }
  const expiry = await client.rpc("actualizar_vencimientos_erp", {
    p_visita: v.data,
  });
  if (expiry.error)
    throw new Error("No se pudo actualizar la vigencia de cotizaciones");
  const [visit, latest, cfg] = await Promise.all([
    client.from("visitas").select("id,estado").eq("id", v.data).single(),
    client
      .from("cotizaciones")
      .select("id,estado,descripcion,revision")
      .eq("visita_id", v.data)
      .order("revision", { ascending: false })
      .limit(1)
      .maybeSingle(),
    client
      .from("configuracion_erp")
      .select("max_descuento_vendedor")
      .eq("clave", "principal")
      .single(),
  ]);
  if (
    !visit.data ||
    !["ingresado", "cotizado", "aprobado"].includes(visit.data.estado) ||
    latest.error ||
    cfg.error
  )
    notFound();
  if (
    latest.data &&
    (latest.data.estado === "borrador" || p.padre !== latest.data.id)
  )
    return (
      <>
        <h1>Cotización existente</h1>
        <Link
          className="underline"
          href={"/sistema/cotizaciones/" + latest.data.id}
        >
          Abrir última revisión
        </Link>
      </>
    );
  const items = latest.data
    ? await client
        .from("cotizacion_items")
        .select(
          "producto_id,nombre,cantidad,descuento_pct,precio_unitario,afecto_igv",
        )
        .eq("cotizacion_id", latest.data.id)
    : null;
  return (
    <>
      <h1>{latest.data ? "Nueva revisión" : "Nueva cotización"}</h1>
      {p.error && (
        <p role="alert">
          No se pudo guardar. Revisa conceptos, vigencia y precios.
        </p>
      )}
      <section className="erp-panel erp-card">
        <QuoteEditor
          visita={v.data}
          padre={latest.data?.id}
          descripcion={latest.data?.descripcion}
          initial={(items?.data ?? []) as QuoteLine[]}
          limit={
            profile.rol === "vendedor"
              ? Math.min(
                  Number(cfg.data.max_descuento_vendedor),
                  Number(profile.max_descuento),
                )
              : undefined
          }
        />
      </section>
    </>
  );
}

import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";

const fechaLima = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "America/Lima",
  dateStyle: "short",
});

export default async function CuentasPorPagar({
  searchParams,
}: {
  searchParams: Promise<{ pagina?: string; estado?: string }>;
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
      "id,numero,proveedor_nombre,total,pagado,saldo,vence,recibida_en,referencia_proveedor",
    );
  const { data, error } = await (
    estado === "pendientes" ? consulta.gt("saldo", 0) : consulta
  )
    .order("vence", { nullsFirst: false })
    .order("recibida_en", { ascending: false })
    .order("numero", { ascending: false })
    .range(desde, desde + 30);
  const hoy = fechaLima.format(new Date());
  return (
    <>
      <header className="erp-section-header">
        <h1>Cuentas por pagar</h1>
        {profile.rol === "admin" && (
          <Link href="/sistema/compras" className="btn btn-outline">
            Ver compras
          </Link>
        )}
        <a
          className="btn btn-outline"
          href={"/sistema/cxp/exportar?estado=" + estado}
        >
          Exportar a Excel
        </a>
      </header>
      <nav className="flex flex-wrap gap-3" aria-label="Estado de las cuentas">
        <Link
          aria-current={estado === "pendientes" ? "page" : undefined}
          href="/sistema/cxp"
          className="underline"
        >
          Pendientes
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
                  <strong>Saldo {sol.format(cuenta.saldo)}</strong>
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
    </>
  );
}

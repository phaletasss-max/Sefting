import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { sol } from "@/lib/sistema/taller";
export default async function Quotes() {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const expiry = await client.rpc("actualizar_vencimientos_erp", {});
  if (expiry.error)
    throw new Error("No se pudo actualizar la vigencia de cotizaciones");
  const result = await client
    .from("cotizaciones")
    .select(
      "id,visita_id,descripcion,correlativo,revision,estado,total,cotizacion_anulaciones(id)",
    )
    .order("creada", { ascending: false })
    .limit(100);
  return (
    <>
      <h1>Cotizaciones de servicio</h1>
      {profile.rol !== "caja" && (
        <Link className="btn" href="/sistema/cotizaciones/nueva">
          Nueva cotización
        </Link>
      )}
      {result.error && (
        <p role="alert">No se pudieron consultar cotizaciones.</p>
      )}
      <section className="erp-panel erp-card">
        <div className="erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Documento</th>
                <th>Descripción</th>
                <th>Estado</th>
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              {result.data?.map((q) => (
                <tr key={q.id}>
                  <td>
                    <Link
                      className="underline"
                      href={"/sistema/cotizaciones/" + q.id}
                    >
                      {q.correlativo ?? "Borrador"} · R{q.revision}
                    </Link>
                  </td>
                  <td>{q.descripcion}</td>
                  <td>
                    {q.cotizacion_anulaciones &&
                    (Array.isArray(q.cotizacion_anulaciones)
                      ? q.cotizacion_anulaciones.length > 0
                      : true)
                      ? "anulada"
                      : q.estado}
                  </td>
                  <td>{sol.format(Number(q.total))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!result.data?.length && !result.error && (
          <p>
            Aún no hay cotizaciones nuevas.{" "}
            <Link
              className="underline"
              href="/sistema/historial-erp?tipo=cotizacion"
            >
              Consultar las cotizaciones importadas
            </Link>
            .
          </p>
        )}
      </section>
    </>
  );
}

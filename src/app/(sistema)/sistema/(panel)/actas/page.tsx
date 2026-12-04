import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime } from "@/lib/sistema/taller";

export default async function Acts() {
  const { client, profile } = await requireAccess();
  if (profile.rol === "mecanico") notFound();
  const result = await client
    .from("actas")
    .select("id,tipo,visita_id,registrada,kilometraje")
    .order("registrada", { ascending: false })
    .limit(60);
  return (
    <>
      <p className="erp-label">TALLER</p>
      <h1>Actas</h1>
      <Link className="btn btn-outline" href="/sistema/actas/evidencias">
        Laboratorio de evidencias (desarrollo)
      </Link>
      <div className="flex flex-wrap gap-4">
        <a
          className="underline"
          href="/sistema/documento/plantilla/ingreso"
          target="_blank"
          rel="noopener"
        >
          Plantilla de ingreso
        </a>
        <a
          className="underline"
          href="/sistema/documento/plantilla/salida"
          target="_blank"
          rel="noopener"
        >
          Plantilla de conformidad
        </a>
      </div>
      {result.error && (
        <p role="alert" className="erp-notice">
          No se pudieron consultar las actas.
        </p>
      )}
      <section className="erp-panel erp-card">
        {result.data?.length ? (
          <div className="erp-table-wrap">
            <table className="erp-table">
              <thead>
                <tr>
                  <th scope="col">Tipo</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Kilometraje</th>
                  <th scope="col">Documento</th>
                </tr>
              </thead>
              <tbody>
                {result.data.map((item) => (
                  <tr key={item.id}>
                    <td>
                      {item.tipo === "ingreso"
                        ? "Ingreso"
                        : "Salida y conformidad"}
                    </td>
                    <td>{dateTime.format(new Date(item.registrada))}</td>
                    <td>{item.kilometraje} km</td>
                    <td>
                      <div className="flex flex-wrap gap-2">
                        <Link
                          className="underline"
                          href={"/sistema/taller/visita/" + item.visita_id}
                        >
                          Ver visita
                        </Link>
                        <a
                          className="underline"
                          href={
                            "/sistema/documento/" +
                            item.tipo +
                            "/" +
                            item.visita_id
                          }
                          target="_blank"
                          rel="noopener"
                        >
                          Imprimir
                        </a>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>Sin actas registradas.</p>
        )}
      </section>
    </>
  );
}

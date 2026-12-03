import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { dateTime, sol } from "@/lib/sistema/taller";

export default async function HistorialERP({
  searchParams,
}: {
  searchParams: Promise<{ vehiculo?: string; cliente?: string; tipo?: string }>;
}) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja"].includes(profile.rol)) notFound();

  const { vehiculo, cliente, tipo } = await searchParams;
  const id = z.uuid().safeParse(vehiculo);
  const owner = z.uuid().safeParse(cliente);
  if ((vehiculo && !id.success) || (cliente && !owner.success)) notFound();
  let query = client
    .from("historial_erp_legacy")
    .select("tipo,legacy_id,codigo,fecha,estado_origen,total")
    .order("fecha", { ascending: false })
    .order("legacy_id")
    .limit(100);
  if (id.success) query = query.eq("vehiculo_id", id.data);
  if (owner.success) query = query.eq("cliente_id", owner.data);
  if (tipo === "cotizacion" || tipo === "venta") query = query.eq("tipo", tipo);
  const { data, error } = await query;

  return (
    <>
      <h1>Historial del ERP anterior</h1>
      <p>
        Cotizaciones y ventas importadas para consulta. Los importes y estados
        corresponden al sistema anterior.
      </p>
      {(id.success || owner.success || tipo) && (
        <p>
          <Link href="/sistema/historial-erp" className="underline">
            Ver todos los registros
          </Link>
        </p>
      )}
      {error ? (
        <p className="erp-notice" role="alert">
          No se pudo cargar el historial.
        </p>
      ) : data.length ? (
        <div className="erp-panel erp-table-wrap">
          <table className="erp-table">
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Tipo</th>
                <th scope="col">Código</th>
                <th scope="col">Estado</th>
                <th scope="col">Total</th>
              </tr>
            </thead>
            <tbody>
              {data.map((row) => (
                <tr key={row.tipo + "." + row.legacy_id}>
                  <td>{dateTime.format(new Date(row.fecha))}</td>
                  <td>{row.tipo === "venta" ? "Venta" : "Cotización"}</td>
                  <td>{row.codigo}</td>
                  <td>{row.estado_origen}</td>
                  <td>{sol.format(row.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>Sin registros históricos para esta consulta.</p>
      )}
    </>
  );
}

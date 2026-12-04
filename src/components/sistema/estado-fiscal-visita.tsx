import Link from "next/link";
import type { requireAccess } from "@/lib/sistema/auth";
import { estadoFiscalVisita } from "@/lib/sistema/estado-fiscal-visita";
type Client = Awaited<ReturnType<typeof requireAccess>>["client"];
export async function EstadoFiscalVisita({
  client,
  venta,
  ventaError = false,
}: {
  client: Client;
  venta: string | null;
  ventaError?: boolean;
}) {
  const q =
    venta && !ventaError
      ? await client
          .from("cpe_ventas_erp")
          .select("tipo,serie,numero,estado,ambiente")
          .eq("venta_id", venta)
          .maybeSingle()
      : null;
  const estado = estadoFiscalVisita(
    venta,
    ventaError,
    q?.data ?? null,
    !!q?.error,
  );
  return (
    <section className="erp-panel erp-card">
      <h2>Venta y comprobante electrónico</h2>
      <p role="status">{estado.texto}</p>
      {venta && !ventaError && (
        <div className="flex flex-wrap gap-2">
          <Link className="btn" href={"/sistema/ventas/" + venta + "#cpe"}>
            Consultar / gestionar comprobante
          </Link>
          <a
            className="btn btn-outline"
            href={"/sistema/ventas/" + venta + "/pdf?doc=nota&formato=a4"}
          >
            Nota interna PDF
          </a>
        </div>
      )}
      <p className="erp-muted">
        La emisión utiliza exclusivamente la venta registrada. Los documentos
        internos no sustituyen al comprobante fiscal. Un CPE aceptado en pruebas
        no acredita una emisión real.
      </p>
    </section>
  );
}

import Link from "next/link";
import { z } from "zod";
import { EstadoConexionSunat } from "@/components/sistema/estado-conexion-sunat";
import { requireAccess } from "@/lib/sistema/auth";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import {
  conSeriesConfiguradas,
  leerParametros,
} from "@/lib/sistema/parametros";
import { dateTime } from "@/lib/sistema/taller";
import { AlertasFiscales } from "../../alertas-fiscales";

const pendiente = z.object({
  id: z.string(),
  venta_id: z.string(),
  serie: z.string(),
  numero: z.coerce.number(),
  estado: z.string(),
  actualizada: z.string(),
});

export default async function ConexionSunat() {
  const { client } = await requireAccess(true);
  const [parametros, cpe, notas] = await Promise.all([
    leerParametros(client),
    client.rpc("cpe_por_consultar"),
    client.rpc("notas_credito_por_consultar"),
  ]);
  const estado = conSeriesConfiguradas(leerConfigCpe(), parametros);
  const error = cpe.error || notas.error;
  const porConsultar = z
    .array(pendiente)
    .safeParse([
      ...(Array.isArray(cpe.data) ? cpe.data : []),
      ...(Array.isArray(notas.data) ? notas.data : []),
    ]);

  return (
    <>
      <header className="erp-section-header">
        <div>
          <p className="erp-label">FINANZAS</p>
          <h1>Conexión SUNAT</h1>
          <p className="erp-muted">
            Emisión de facturas y boletas electrónicas mediante un proveedor
            PSE/OSE autorizado.
          </p>
        </div>
        <Link className="btn btn-outline" href="/sistema/facturacion">
          Volver a facturación
        </Link>
      </header>

      <section className="erp-panel erp-card">
        <h2>Estado actual</h2>
        <EstadoConexionSunat estado={estado} />
        <p className="mt-3">
          <Link className="underline" href="/sistema/configuracion/facturacion">
            Configurar, probar la conexión y ver los pasos
          </Link>{" "}
          (Configuración → Facturación electrónica).
        </p>
      </section>

      <AlertasFiscales client={client} detalle />
      <section className="erp-panel erp-card">
        <h2>Comprobantes por consultar</h2>
        <p className="erp-muted">La recuperación automática, si se configura y homologa, consulta el estado existente sin reenviar la emisión. Los documentos sin proveedor identificado requieren revisión manual.</p>
        {error || !porConsultar.success ? (
          <p role="alert">No se pudo cargar la lista. Revisa Diagnóstico.</p>
        ) : porConsultar.data.length ? (
          <ul className="space-y-2">
            {porConsultar.data.map((c) => (
              <li key={c.id}>
                <Link
                  className="underline font-semibold"
                  href={`/sistema/ventas/${c.venta_id}#cpe`}
                >
                  {c.serie}-{c.numero}
                </Link>{" "}
                · {c.estado} · {dateTime.format(new Date(c.actualizada))}
              </li>
            ))}
          </ul>
        ) : (
          <p className="erp-muted">No hay envíos pendientes de confirmar.</p>
        )}
      </section>
    </>
  );
}

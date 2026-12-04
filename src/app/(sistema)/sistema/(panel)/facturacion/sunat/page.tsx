import Link from "next/link";
import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import { dateTime } from "@/lib/sistema/taller";

const pendiente = z.object({
  id: z.string(),
  venta_id: z.string(),
  serie: z.string(),
  numero: z.coerce.number(),
  estado: z.string(),
  actualizada: z.string(),
});

const variables = [
  ["CPE_PROVEEDOR", "simulado (para probar) o pse (proveedor real)"],
  ["CPE_AMBIENTE", "pruebas o produccion"],
  ["CPE_API_URL", "URL https de la API de tu proveedor (solo modo pse)"],
  [
    "CPE_API_TOKEN",
    "token de tu proveedor (solo modo pse, se guarda como secreto)",
  ],
  ["CPE_SERIE_FACTURA", "serie autorizada de facturas, p. ej. F001"],
  ["CPE_SERIE_BOLETA", "serie autorizada de boletas, p. ej. B001"],
  [
    "CPE_SERIE_NC_FACTURA",
    "serie de notas de crédito de facturas, p. ej. FC01 (por defecto)",
  ],
  [
    "CPE_SERIE_NC_BOLETA",
    "serie de notas de crédito de boletas, p. ej. BC01 (por defecto)",
  ],
  [
    "CPE_PRIMER_NUMERO",
    "correlativo inicial si la serie es nueva en el ERP (por defecto 1)",
  ],
  [
    "CPE_ESTABLECIMIENTO",
    "código de 4 dígitos del establecimiento, p. ej. 0000",
  ],
  [
    "SUPABASE_SERVICE_ROLE_KEY",
    "clave de servicio de Supabase (ya usada por el sitio)",
  ],
] as const;

export default async function ConexionSunat() {
  const { client } = await requireAccess(true);
  const estado = leerConfigCpe();
  const [cpe, notas] = await Promise.all([
    client.rpc("cpe_por_consultar"),
    client.rpc("notas_credito_por_consultar"),
  ]);
  const error = cpe.error || notas.error;
  const porConsultar = z
    .array(pendiente)
    .safeParse([
      ...(Array.isArray(cpe.data) ? cpe.data : []),
      ...(Array.isArray(notas.data) ? notas.data : []),
    ]);
  const host =
    estado.listo && estado.config.url ? new URL(estado.config.url).host : null;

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
        {estado.listo ? (
          <dl className="erp-kpis mt-3">
            <div className="erp-panel erp-kpi">
              <dt>Modo</dt>
              <dd className="erp-kpi-valor erp-kpi-texto">
                {estado.config.proveedor === "simulado"
                  ? "Simulado (sin validez)"
                  : "Proveedor PSE/OSE"}
              </dd>
              {host && <dd className="erp-muted text-sm">{host}</dd>}
            </div>
            <div className="erp-panel erp-kpi">
              <dt>Ambiente</dt>
              <dd className="erp-kpi-valor erp-kpi-texto">
                {estado.config.ambiente === "produccion"
                  ? "Producción"
                  : "Pruebas"}
              </dd>
              <dd className="erp-muted text-sm">
                {estado.config.ambiente === "produccion"
                  ? "Los comprobantes cuentan en la vista RUC."
                  : "No cuentan en la vista RUC."}
              </dd>
            </div>
            <div className="erp-panel erp-kpi">
              <dt>Series</dt>
              <dd className="erp-kpi-valor erp-kpi-texto">
                {estado.config.series.factura} · {estado.config.series.boleta}
              </dd>
              <dd className="erp-muted text-sm">
                Inicio {estado.config.primerNumero}
              </dd>
            </div>
          </dl>
        ) : (
          <>
            <p className="erp-notice" role="status">
              La emisión electrónica está desactivada. Falta configurar:
            </p>
            <ul className="list-disc pl-5 mt-2 space-y-1">
              {estado.faltantes.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </>
        )}
        {estado.avisos.length > 0 && (
          <ul className="erp-muted text-sm list-disc pl-5 mt-3">
            {estado.avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        )}
      </section>

      <section className="erp-panel erp-card">
        <h2>Comprobantes por consultar</h2>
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

      <section className="erp-panel erp-card">
        <h2>Cómo conectar tu proveedor</h2>
        <ol className="list-decimal pl-5 space-y-3">
          <li>
            <strong>Prueba sin proveedor.</strong> En Vercel → Settings →
            Environment Variables, crea <code>CPE_PROVEEDOR=simulado</code> y{" "}
            <code>CPE_ESTABLECIMIENTO=0000</code>. Vuelve a desplegar. Desde una
            venta pagada, reserva una boleta y pulsa «Enviar a SUNAT»: quedará
            aceptada en modo simulado, sin validez tributaria.
          </li>
          <li>
            <strong>Contrata un PSE/OSE</strong> con API JSON (formato
            «generar_comprobante», como Nubefact y compatibles). Pide la URL de
            la API, el token y acceso a su ambiente de pruebas (demo).
          </li>
          <li>
            <strong>Confirma con tu contador</strong> el código de
            establecimiento, las series autorizadas (F001, B001…) y el último
            correlativo emitido, para no repetir números.
          </li>
          <li>
            <strong>Conecta el ambiente de pruebas:</strong>{" "}
            <code>CPE_PROVEEDOR=pse</code>, <code>CPE_AMBIENTE=pruebas</code>,{" "}
            <code>CPE_API_URL</code> y <code>CPE_API_TOKEN</code> del demo del
            proveedor (marca el token como secreto). Emite una factura y una
            boleta de prueba y revisa que el PDF, XML y CDR abran desde la
            venta.
          </li>
          <li>
            <strong>Pasa a producción:</strong> cambia la URL y el token por los
            de producción, <code>CPE_AMBIENTE=produccion</code> y, si la serie
            ya tenía comprobantes, <code>CPE_PRIMER_NUMERO</code> con el
            siguiente número. Emite un primer comprobante real y verifícalo en
            la{" "}
            <a
              className="underline"
              href="https://ww3.sunat.gob.pe/ol-ti-itconsvalicpe/ConsValiCpe.htm"
              target="_blank"
              rel="noreferrer"
            >
              consulta de validez de SUNAT
            </a>
            .
          </li>
          <li>
            <strong>Si un envío queda «por confirmar»</strong> (corte de red),
            usa «Consultar estado» en la venta. No vuelvas a emitir: el número
            ya está reservado.
          </li>
        </ol>
        <details className="mt-4">
          <summary>Variables de entorno</summary>
          <div className="erp-table-wrap">
            <table className="erp-table">
              <tbody>
                {variables.map(([nombre, uso]) => (
                  <tr key={nombre}>
                    <th scope="row">
                      <code>{nombre}</code>
                    </th>
                    <td>{uso}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </section>
    </>
  );
}

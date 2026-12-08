import type { EstadoConfigCpe } from "@/lib/sistema/cpe/config";

/** Estado de la emisión electrónica: modo, ambiente y series, o lo que falta configurar. */
export function EstadoConexionSunat({ estado }: { estado: EstadoConfigCpe }) {
  const host =
    estado.listo && estado.config.url ? new URL(estado.config.url).host : null;
  return (
    <>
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
    </>
  );
}

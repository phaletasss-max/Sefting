"use client";
import { useState } from "react";
import {
  consolidarAlcance,
  type CotizacionAlcance,
  type DecisionAlcance,
} from "@/lib/sistema/alcance-venta";
const moneda = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "PEN",
});
export function RevisionAlcance({
  cotizacion,
}: {
  cotizacion: CotizacionAlcance;
}) {
  const [seleccion, setSeleccion] = useState<
    Record<string, { estado: string; motivo: string }>
  >({});
  const decisiones: DecisionAlcance[] =
    cotizacion.lineas.flatMap<DecisionAlcance>((l) => {
      const x = seleccion[l.id];
      if (x?.estado === "realizada")
        return [{ linea_id: l.id, estado: "realizada" } as const];
      if (x?.estado === "diferida")
        return [
          { linea_id: l.id, estado: "diferida", motivo: x.motivo } as const,
        ];
      return [];
    });
  const plan = consolidarAlcance(
    {
      visita: cotizacion.visita_id,
      orden: cotizacion.orden_id,
      principal: cotizacion.id,
      cotizaciones: [cotizacion],
    },
    decisiones,
  );
  return (
    <section className="erp-panel erp-card">
      <h2>Revisión previa al cierre comercial</h2>
      <p className="erp-notice">
        Preparación de alcance con la cotización real. No guarda decisiones, no
        autoriza trabajos ni genera ventas. No utilices el resultado como
        comprobante. La conversión por línea requiere la integración final.
      </p>
      <p className="erp-muted">
        Confirma individualmente los trabajos completos o indica el motivo del
        diferimiento. Si se realizó una cantidad parcial, debe dividirse y
        aprobarse comercialmente antes de registrar la venta.
      </p>
      <div className="space-y-3">
        {cotizacion.lineas.map((l) => {
          const x = seleccion[l.id] ?? { estado: "", motivo: "" };
          return (
            <fieldset key={l.id} className="erp-panel erp-card">
              <legend className="font-semibold">{l.descripcion}</legend>
              <p>
                {l.cantidad} {l.unidad} · {moneda.format(l.total)}
              </p>
              <label>
                Resultado
                <select
                  value={x.estado}
                  onChange={(e) =>
                    setSeleccion((old) => ({
                      ...old,
                      [l.id]: { estado: e.target.value, motivo: x.motivo },
                    }))
                  }
                >
                  <option value="">Por confirmar</option>
                  <option value="realizada">Realizado en su totalidad</option>
                  <option value="diferida">No realizado / diferido</option>
                  <option value="parcial">
                    Cantidad parcial (requiere revisión)
                  </option>
                </select>
              </label>
              {x.estado === "diferida" && (
                <label>
                  Motivo
                  <textarea
                    maxLength={240}
                    value={x.motivo}
                    onChange={(e) =>
                      setSeleccion((old) => ({
                        ...old,
                        [l.id]: { ...x, motivo: e.target.value },
                      }))
                    }
                  />
                </label>
              )}
              {x.estado === "parcial" && (
                <p className="erp-muted">
                  No se calcula un importe parcial sin autorización del nuevo
                  desglose.
                </p>
              )}
            </fieldset>
          );
        })}
      </div>
      {plan.ok ? (
        <div role="status" className="mt-3">
          <p>
            {plan.realizadas.length} realizadas · {plan.diferidas.length}{" "}
            diferidas
          </p>
          <dl className="erp-grid">
            <div>
              <dt>Subtotal previsto</dt>
              <dd>{moneda.format(plan.subtotal)}</dd>
            </div>
            <div>
              <dt>IGV</dt>
              <dd>{moneda.format(plan.igv)}</dd>
            </div>
            <div>
              <dt>Total previsto</dt>
              <dd>{moneda.format(plan.total)}</dd>
            </div>
          </dl>
          {!plan.convertible && (
            <p className="erp-muted">Sin importe cobrable previsto.</p>
          )}
        </div>
      ) : (
        <p role="status" className="erp-muted">
          {plan.mensaje}
        </p>
      )}
      <button
        type="button"
        className="btn btn-outline"
        onClick={() => setSeleccion({})}
      >
        Limpiar revisión
      </button>
    </section>
  );
}

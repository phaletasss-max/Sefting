import Link from "next/link";
import {
  diasAlerta,
  fechaCorta,
  textoVencimiento,
  type AlertaVehiculo,
} from "@/lib/sistema/vencimientos";

const etiqueta: Record<AlertaVehiculo["tipo"], string> = {
  soat: "SOAT",
  revision_tecnica: "Revisión técnica",
  mantenimiento: "Mantenimiento",
};

/** Avisos del tablero: SOAT, revisión técnica y mantenimientos de los próximos 30 días. */
export function AlertasVehiculos({
  alertas,
  error,
  avisos = false,
}: {
  alertas: AlertaVehiculo[];
  error: boolean;
  /** PT-17.2: muestra el acceso a los recordatorios (admin y ventas). */
  avisos?: boolean;
}) {
  return (
    <section id="alertas" className="erp-panel erp-card">
      <h2>Vencimientos y mantenimientos</h2>
      <p className="erp-muted">
        SOAT, revisión técnica y mantenimientos que vencen en los próximos{" "}
        {diasAlerta} días o ya vencieron.
      </p>
      {avisos && (
        <p>
          <Link className="underline" href="/sistema/taller/recordatorios">
            Avisar a los clientes por WhatsApp
          </Link>
        </p>
      )}
      {error ? (
        <p role="alert" className="erp-notice">
          No se pudieron consultar los vencimientos.
        </p>
      ) : alertas.length ? (
        <ul className="space-y-2">
          {alertas.map((a) => (
            <li
              key={a.tipo + a.vehiculo_id + (a.mantenimiento_id ?? "")}
              className={a.dias !== null && a.dias < 0 ? "font-medium" : ""}
            >
              <Link
                className="underline font-semibold"
                href={
                  "/sistema/taller/vehiculo/" +
                  a.vehiculo_id +
                  (a.tipo === "mantenimiento" ? "/mantenimiento" : "")
                }
              >
                {a.placa}
              </Link>{" "}
              · {etiqueta[a.tipo]}
              {a.tipo === "mantenimiento" && <>: {a.detalle}</>} ·{" "}
              {textoVencimiento(a.dias)}
              {a.vence && <> ({fechaCorta(a.vence)})</>}
              <span className="erp-muted"> · {a.cliente}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>Nada por vencer en los próximos {diasAlerta} días.</p>
      )}
    </section>
  );
}

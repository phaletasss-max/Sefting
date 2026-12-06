"use client";

import { useActionState, useState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  mediosAprobacionCotizacion,
  type AccionCotizacion,
  type EstadoTransicionCotizacion,
} from "@/lib/sistema/cotizaciones";
import {
  convertirCotizacionAVenta,
  registrarTransicionCotizacion,
} from "./actions";

const inicial: EstadoTransicionCotizacion = {
  error: "",
  valores: { nombre: "", medio: "", motivo: "" },
};
const botones: Record<AccionCotizacion, string> = {
  enviar: "Registrar envío",
  aprobar: "Confirmar aprobación",
  rechazar: "Confirmar rechazo",
};

function FormularioTransicion({
  id,
  visita,
  accion,
}: {
  id: string;
  visita: string | null;
  accion: AccionCotizacion;
}) {
  const [estado, form, pendiente] = useActionState(
    registrarTransicionCotizacion,
    inicial,
  );
  const [valores, setValores] = useState(estado.valores);

  return (
    <form action={form} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="visita" value={visita ?? ""} />
      <input type="hidden" name="accion" value={accion} />
      {accion === "aprobar" && (
        <fieldset className="grid gap-3 sm:grid-cols-2" disabled={pendiente}>
          <label>
            Nombre de quien aprobó
            <input
              name="nombre"
              value={valores.nombre}
              onChange={(event) =>
                setValores({ ...valores, nombre: event.target.value })
              }
              required
              minLength={2}
              maxLength={120}
            />
          </label>
          <label>
            Medio de aprobación
            <select
              name="medio"
              value={valores.medio}
              onChange={(event) =>
                setValores({ ...valores, medio: event.target.value })
              }
              required
            >
              <option value="">Selecciona el medio</option>
              {Object.entries(mediosAprobacionCotizacion).map(
                ([valor, etiqueta]) => (
                  <option key={valor} value={valor}>
                    {etiqueta}
                  </option>
                ),
              )}
            </select>
          </label>
        </fieldset>
      )}
      {accion === "rechazar" && (
        <label>
          Motivo del rechazo
          <textarea
            name="motivo"
            value={valores.motivo}
            onChange={(event) =>
              setValores({ ...valores, motivo: event.target.value })
            }
            required
            minLength={3}
            maxLength={240}
            disabled={pendiente}
          />
        </label>
      )}
      {estado.error && (
        <p role="alert" className="erp-notice">
          {estado.error}
        </p>
      )}
      <button className="btn justify-self-start" disabled={pendiente}>
        {pendiente ? "Registrando…" : botones[accion]}
      </button>
    </form>
  );
}

export function TransicionesCotizacion({
  id,
  visita,
  estado,
}: {
  id: string;
  visita: string | null;
  estado: "borrador" | "enviada";
}) {
  if (estado === "borrador")
    return (
      <div className="grid gap-2">
        <p className="erp-muted">
          Registra el envío después de compartir esta versión con el cliente.
        </p>
        <FormularioTransicion id={id} visita={visita} accion="enviar" />
      </div>
    );
  return (
    <>
      <Desplegable
        etiqueta="Registrar aprobación"
        etiquetaAbierta="Cerrar aprobación"
      >
        <FormularioTransicion id={id} visita={visita} accion="aprobar" />
      </Desplegable>
      <Desplegable
        etiqueta="Registrar rechazo"
        etiquetaAbierta="Cerrar rechazo"
      >
        <FormularioTransicion id={id} visita={visita} accion="rechazar" />
      </Desplegable>
    </>
  );
}

export function ConvertirAVenta({
  id,
  visita,
}: {
  id: string;
  visita: string | null;
}) {
  const [estado, form, pendiente] = useActionState(convertirCotizacionAVenta, {
    error: "",
  });
  return (
    <form action={form} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="visita" value={visita ?? ""} />
      <p className="erp-muted">
        Crea una venta con las mismas líneas y totales de esta cotización
        aprobada.
      </p>
      {estado.error && (
        <p role="alert" className="erp-notice">
          {estado.error}
        </p>
      )}
      <button className="btn justify-self-start" disabled={pendiente}>
        {pendiente ? "Convirtiendo…" : "Convertir a venta"}
      </button>
    </form>
  );
}

"use client";

import { useActionState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  enviarCorreoComprobante,
  type EstadoCorreoComprobante,
} from "./correo-actions";

const inicial: EstadoCorreoComprobante = { error: "", ok: "" };
const nombres: Record<string, string> = {
  reservado: "en curso",
  aceptado: "aceptado por el proveedor (entrega no confirmada)",
  incierto: "incierto, revisar el proveedor",
};

/** PT-26.3: el comprobante aceptado, por correo al cliente (y copia al buzón de archivo). */
export function CorreoComprobante({
  venta,
  correo,
  envios,
}: {
  venta: string;
  correo: string | null;
  envios: { estado: string; registrada: string }[];
}) {
  const [estado, action, pending] = useActionState(
    enviarCorreoComprobante,
    inicial,
  );
  const enCurso = envios.some((e) => e.estado === "reservado");
  return (
    <Desplegable etiqueta="Enviar por correo" etiquetaAbierta="Cerrar">
      {envios.length > 0 && (
        <ul className="erp-muted text-sm">
          {envios.map((e) => (
            <li key={e.registrada}>
              {new Date(e.registrada).toLocaleString("es-PE", {
                timeZone: "America/Lima",
              })}{" "}
              · {nombres[e.estado] ?? e.estado}
            </li>
          ))}
        </ul>
      )}
      {!correo ? (
        <p>
          No hay un único cliente registrado con el DNI o RUC del comprobante y
          con correo. Revisa la ficha del cliente.
        </p>
      ) : enCurso || envios.length >= 3 ? (
        <p className="erp-muted text-sm">
          {enCurso
            ? "Hay un envío en curso."
            : "Ya se envió 3 veces; entrégalo por otro medio."}
        </p>
      ) : (
        <form action={action} className="erp-form erp-fields">
          <input type="hidden" name="venta" value={venta} />
          <input type="hidden" name="correo" value={correo} />
          <p>
            Destinatario: <strong>{correo}</strong>
          </p>
          <label>
            <input
              type="checkbox"
              name="confirmacion"
              value="1"
              required
              disabled={pending}
            />{" "}
            Confirmo que este correo es del cliente y autorizo el envío del PDF.
          </label>
          <div>
            <button className="btn btn-outline" disabled={pending}>
              {pending ? "Enviando…" : "Enviar PDF por correo"}
            </button>
          </div>
        </form>
      )}
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </Desplegable>
  );
}

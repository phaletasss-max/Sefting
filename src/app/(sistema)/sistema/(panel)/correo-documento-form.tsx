"use client";
import { useActionState } from "react";
import {
  enviarCorreoDocumento,
  guardarCorreoProveedor,
  type EstadoCorreoDocumento,
} from "./correo-documento-actions";

function Mensaje({ estado }: { estado: EstadoCorreoDocumento }) {
  const texto = estado.error ?? estado.ok;
  return texto ? (
    <p className="erp-notice" role={estado.error ? "alert" : "status"}>
      {texto}
    </p>
  ) : null;
}

export function EnviarDocumento({
  campos,
  correo,
}: {
  campos: Record<string, string>;
  correo: string;
}) {
  const [estado, accion, enviando] = useActionState(enviarCorreoDocumento, {});
  return (
    <form action={accion} className="erp-form erp-fields">
      {Object.entries({ ...campos, correo }).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <p>
        Destinatario: <strong>{correo}</strong>
      </p>
      <label>
        <input
          type="checkbox"
          name="confirmacion"
          value="1"
          required
          disabled={enviando}
        />{" "}
        Confirmo que el correo es correcto y autorizo el envío del PDF.
      </label>
      <div>
        <button className="btn btn-outline" disabled={enviando}>
          {enviando ? "Enviando…" : "Enviar PDF"}
        </button>
      </div>
      <Mensaje estado={estado} />
    </form>
  );
}

export function CorreoProveedor({
  proveedor,
  compra,
  correo,
}: {
  proveedor: string;
  compra: string;
  correo: string | null;
}) {
  const [estado, accion, guardando] = useActionState(
    guardarCorreoProveedor,
    {},
  );
  return (
    <form action={accion} className="erp-form erp-fields">
      <input type="hidden" name="proveedor" value={proveedor} />
      <input type="hidden" name="compra" value={compra} />
      <label>
        Correo del proveedor
        <input
          name="correo"
          type="email"
          required
          maxLength={120}
          autoComplete="off"
          defaultValue={correo ?? ""}
        />
      </label>
      <div>
        <button className="btn btn-outline" disabled={guardando}>
          {correo ? "Cambiar correo" : "Guardar correo"}
        </button>
      </div>
      <Mensaje estado={estado} />
    </form>
  );
}

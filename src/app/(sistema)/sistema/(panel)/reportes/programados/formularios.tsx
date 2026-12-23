"use client";
import { useActionState } from "react";
import {
  activarReporte,
  enviarAhora,
  programarReporte,
  type EstadoPrograma,
} from "./actions";

function Mensaje({ estado }: { estado: EstadoPrograma }) {
  const texto = estado.error ?? estado.aviso;
  return texto ? (
    <p className="erp-notice" role={estado.error ? "alert" : "status"}>
      {texto}
    </p>
  ) : null;
}

export function ProgramarReporte({
  solicitud,
  opciones,
}: {
  solicitud: string;
  opciones: { valor: string; texto: string }[];
}) {
  const [estado, accion, guardando] = useActionState(programarReporte, {});
  return (
    <form action={accion} className="erp-form erp-fields">
      <input type="hidden" name="id" value={solicitud} />
      <label>
        Reporte
        <select
          name="programa"
          required
          defaultValue={estado.valores?.programa ?? ""}
          key={estado.valores?.programa}
        >
          <option value="">Elige un reporte</option>
          {opciones.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.texto}
            </option>
          ))}
        </select>
      </label>
      <label>
        Enviar a
        <input
          name="destinatario"
          type="email"
          required
          maxLength={120}
          autoComplete="off"
          placeholder="contador@ejemplo.com"
          defaultValue={estado.valores?.destinatario}
        />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" name="confirmacion" value="1" required />
        Esta persona puede ver esta información
      </label>
      <div>
        <button className="btn" disabled={guardando}>
          {guardando ? "Guardando…" : "Programar"}
        </button>
      </div>
      <Mensaje estado={estado} />
    </form>
  );
}

export function CambiarReporte({
  id,
  activo,
}: {
  id: string;
  activo: boolean;
}) {
  const [estado, accion, guardando] = useActionState(activarReporte, {});
  return (
    <form action={accion}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="activo" value={activo ? "0" : "1"} />
      <button className="btn btn-outline" disabled={guardando}>
        {activo ? "Pausar" : "Activar"}
      </button>
      <Mensaje estado={estado} />
    </form>
  );
}

export function EnviarAhora() {
  const [estado, accion, enviando] = useActionState(enviarAhora, {});
  return (
    <form action={accion} className="space-y-3">
      <button className="btn btn-outline" disabled={enviando}>
        {enviando ? "Enviando…" : "Enviar ahora lo pendiente"}
      </button>
      <Mensaje estado={estado} />
    </form>
  );
}

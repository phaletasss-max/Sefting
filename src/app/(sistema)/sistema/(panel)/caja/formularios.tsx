"use client";

import { useActionState, useState } from "react";
import { abrirTurno, cerrarTurno, registrarMovimiento } from "./actions";

const estado = { error: "" };
const maximo = "9999999999.99";

export function FormularioApertura({ intento }: { intento: string }) {
  const [feedback, action, pending] = useActionState(abrirTurno, estado);
  const [id] = useState(intento);
  const [apertura, setApertura] = useState("");
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <label>
        Efectivo de apertura
        <input
          name="apertura"
          type="number"
          min="0"
          max={maximo}
          step="0.01"
          required
          value={apertura}
          onChange={(event) => setApertura(event.target.value)}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Abriendo…" : "Abrir turno"}
      </button>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}

export function FormularioMovimiento({
  turno,
  intento,
}: {
  turno: string;
  intento: string;
}) {
  const [feedback, action, pending] = useActionState(
    registrarMovimiento,
    estado,
  );
  const [id] = useState(intento);
  const [tipo, setTipo] = useState("ingreso");
  const [importe, setImporte] = useState("");
  const [concepto, setConcepto] = useState("");
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="turno" value={turno} />
      <label>
        Movimiento
        <select
          name="tipo"
          value={tipo}
          onChange={(event) => setTipo(event.target.value)}
        >
          <option value="ingreso">Ingreso adicional</option>
          <option value="retiro">Retiro</option>
        </select>
      </label>
      <label>
        Importe en efectivo
        <input
          name="importe"
          type="number"
          min="0.01"
          max={maximo}
          step="0.01"
          required
          value={importe}
          onChange={(event) => setImporte(event.target.value)}
        />
      </label>
      <label>
        Concepto
        <input
          name="concepto"
          minLength={3}
          maxLength={200}
          required
          value={concepto}
          onChange={(event) => setConcepto(event.target.value)}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Guardando…" : "Registrar movimiento"}
      </button>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}

export function FormularioCierre({ turno }: { turno: string }) {
  const [feedback, action, pending] = useActionState(cerrarTurno, estado);
  const [contado, setContado] = useState("");
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="turno" value={turno} />
      <label>
        Efectivo contado
        <input
          name="contado"
          type="number"
          min="0"
          max={maximo}
          step="0.01"
          required
          value={contado}
          onChange={(event) => setContado(event.target.value)}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Cerrando…" : "Cerrar y guardar arqueo"}
      </button>
      {feedback.error && (
        <p className="erp-notice" role="alert">
          {feedback.error}
        </p>
      )}
    </form>
  );
}

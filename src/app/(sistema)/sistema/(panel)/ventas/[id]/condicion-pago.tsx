"use client";

import { useActionState, useState } from "react";
import {
  definirCondicionPago,
  type EstadoCondicion,
} from "./condicion-actions";

const inicial: EstadoCondicion = { error: "", ok: "" };

/** PT-09.4: contado (por defecto) o crédito con la fecha en que el cliente paga el saldo. */
export function CondicionPago({
  venta,
  forma,
  vence,
  minimo,
  maximo,
}: {
  venta: string;
  forma: "contado" | "credito";
  vence: string | null;
  minimo: string;
  maximo: string;
}) {
  const [elegida, setElegida] = useState(forma);
  const [estado, action, pending] = useActionState(
    definirCondicionPago,
    inicial,
  );
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="venta" value={venta} />
      <label>
        Condición
        <select
          name="forma"
          value={elegida}
          onChange={(e) => setElegida(e.target.value as typeof forma)}
        >
          <option value="contado">Contado</option>
          <option value="credito">Crédito</option>
        </select>
      </label>
      {elegida === "credito" && (
        <label>
          Fecha de pago del saldo
          <input
            type="date"
            name="vence"
            required
            min={minimo}
            max={maximo}
            defaultValue={vence ?? ""}
          />
        </label>
      )}
      <div>
        <button className="btn" disabled={pending}>
          Guardar condición
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice sm:col-span-2" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && (
        <p className="sm:col-span-2" role="status">
          {estado.ok}
        </p>
      )}
    </form>
  );
}

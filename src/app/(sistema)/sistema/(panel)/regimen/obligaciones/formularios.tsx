"use client";

import { useActionState } from "react";
import { regimenesTributarios } from "@/lib/sistema/regimen";
import { reportesDisponibles } from "@/lib/sistema/obligaciones-regimen";
import {
  confirmarObligacion,
  guardarObligacion,
  retirarObligacion,
  type EstadoObligacion,
} from "./actions";

const inicial: EstadoObligacion = { error: "", ok: "" };

function Mensajes({ estado }: { estado: EstadoObligacion }) {
  return (
    <>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </>
  );
}

/** Alta o corrección (con `actual`) de una obligación del régimen. */
export function FormularioObligacion({
  actual,
}: {
  actual?: {
    id: string;
    regimen: string;
    desde: string;
    hasta: string;
    unidad: string;
    obligacion: string;
    enlace: string;
    fuente: string;
  };
}) {
  const [estado, action, pending] = useActionState(guardarObligacion, inicial);
  const v = estado.valores ?? actual ?? {};
  const valor = (clave: string) =>
    (v as Record<string, string | undefined>)[clave] ?? "";
  return (
    <form
      action={action}
      className="erp-form erp-fields"
      key={estado.ok ? "ok" : "edicion"}
    >
      <input type="hidden" name="id" value={actual?.id ?? ""} />
      <label>
        Régimen
        <select name="regimen" defaultValue={valor("regimen")} required>
          <option value="" disabled>
            Elige un régimen
          </option>
          {Object.entries(regimenesTributarios).map(([codigo, nombre]) => (
            <option key={codigo} value={codigo}>
              {nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="sm:col-span-2">
        Obligación (registro o libro)
        <input
          name="obligacion"
          required
          minLength={3}
          maxLength={200}
          defaultValue={valor("obligacion")}
        />
      </label>
      <label>
        Ingresos del año desde
        <input
          name="desde"
          inputMode="decimal"
          pattern="[0-9]{1,10}(\.[0-9]{1,2})?"
          placeholder="0"
          defaultValue={valor("desde")}
        />
      </label>
      <label>
        Hasta (vacío: sin límite)
        <input
          name="hasta"
          inputMode="decimal"
          pattern="[0-9]{1,10}(\.[0-9]{1,2})?"
          defaultValue={valor("hasta")}
        />
      </label>
      <label>
        Unidad del rango
        <select name="unidad" defaultValue={valor("unidad") || "soles"}>
          <option value="soles">Soles</option>
          <option value="uit">UIT del año</option>
        </select>
      </label>
      <label>
        Exportación en el ERP
        <select name="enlace" defaultValue={valor("enlace")}>
          <option value="">La lleva el contador</option>
          {Object.entries(reportesDisponibles).map(([ruta, nombre]) => (
            <option key={ruta} value={ruta}>
              {nombre}
            </option>
          ))}
        </select>
      </label>
      <label className="sm:col-span-2">
        Fuente (norma o indicación del contador)
        <input
          name="fuente"
          required
          minLength={3}
          maxLength={300}
          defaultValue={valor("fuente")}
        />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending
            ? "Guardando…"
            : actual
              ? "Guardar corrección"
              : "Agregar obligación"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioConfirmarObligacion({ id }: { id: string }) {
  const [estado, action, pending] = useActionState(
    confirmarObligacion,
    inicial,
  );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <label>
        Contador que la confirmó
        <input
          name="contador"
          required
          minLength={3}
          maxLength={120}
          defaultValue={estado.valores?.contador ?? ""}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Confirmando…" : "Marcar como confirmada por el contador"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioRetirarObligacion({ id }: { id: string }) {
  const [estado, action, pending] = useActionState(retirarObligacion, inicial);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <label>
        Motivo para retirarla
        <input
          name="motivo"
          required
          minLength={3}
          maxLength={240}
          defaultValue={estado.valores?.motivo ?? ""}
        />
      </label>
      <button className="btn btn-outline" disabled={pending}>
        {pending ? "Retirando…" : "Retirar obligación"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

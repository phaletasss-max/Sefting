"use client";

import { useActionState, useState } from "react";
import {
  clavesParametro,
  regimenesTributarios,
  unidadesParametro,
} from "@/lib/sistema/regimen";
import {
  anularRegimen,
  cambiarRegimen,
  confirmarParametro,
  guardarParametro,
  retirarParametro,
  type EstadoFormulario,
} from "./actions";

const inicial: EstadoFormulario = { error: "", ok: "" };

function Mensajes({ estado }: { estado: EstadoFormulario }) {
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

export function FormularioCambioRegimen({ mesActual }: { mesActual: string }) {
  const [estado, action, pending] = useActionState(cambiarRegimen, inicial);
  const v = estado.valores ?? {};
  return (
    <form
      action={action}
      className="erp-form erp-fields"
      key={estado.ok ? "ok" : "edicion"}
    >
      <label>
        Nuevo régimen
        <select name="regimen" defaultValue={v.regimen ?? ""} required>
          <option value="" disabled>
            Elige un régimen
          </option>
          {Object.entries(regimenesTributarios).map(([valor, etiqueta]) => (
            <option key={valor} value={valor}>
              {etiqueta}
            </option>
          ))}
        </select>
      </label>
      <label>
        Rige desde el mes
        <input
          type="month"
          name="desde"
          required
          max={mesActual}
          min="2000-01"
          defaultValue={v.desde ?? mesActual}
        />
      </label>
      <label className="sm:col-span-2">
        Motivo (por ejemplo, la indicación del contador)
        <textarea
          name="motivo"
          required
          minLength={3}
          maxLength={240}
          defaultValue={v.motivo ?? ""}
        />
      </label>
      <label className="sm:col-span-2">
        <input
          type="checkbox"
          name="confirmado"
          value="si"
          required
          defaultChecked={v.confirmado === "si"}
        />{" "}
        Confirmo el cambio. El régimen decide qué comprobantes se pueden emitir
        (con Nuevo RUS no se emiten facturas) y qué topes se vigilan.
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Registrando…" : "Registrar cambio de régimen"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioAnularRegimen({ id }: { id: string }) {
  const [estado, action, pending] = useActionState(anularRegimen, inicial);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <label>
        Motivo de la anulación
        <textarea
          name="motivo"
          required
          minLength={3}
          maxLength={240}
          defaultValue={estado.valores?.motivo ?? ""}
        />
      </label>
      <button className="btn btn-outline" disabled={pending}>
        {pending ? "Anulando…" : "Anular registro"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioParametro({
  anio,
  hoy,
}: {
  anio: number;
  hoy: string;
}) {
  const [estado, action, pending] = useActionState(guardarParametro, inicial);
  const v = estado.valores ?? {};
  const [clave, setClave] = useState(v.clave ?? "uit");
  const esUit = clave === "uit";
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="anio" value={anio} />
      <label>
        Parámetro
        <select
          name="clave"
          value={clave}
          onChange={(e) => setClave(e.target.value)}
        >
          {Object.entries(clavesParametro).map(([valor, etiqueta]) => (
            <option key={valor} value={valor}>
              {etiqueta}
            </option>
          ))}
        </select>
      </label>
      <label>
        Régimen
        <select
          name="regimen"
          defaultValue={v.regimen ?? ""}
          disabled={esUit}
          required={!esUit}
        >
          <option value="">{esUit ? "No aplica" : "Elige un régimen"}</option>
          {Object.entries(regimenesTributarios).map(([valor, etiqueta]) => (
            <option key={valor} value={valor}>
              {etiqueta}
            </option>
          ))}
        </select>
      </label>
      <label>
        Valor
        <input
          name="valor"
          inputMode="decimal"
          required
          pattern="[0-9]{1,10}(\.[0-9]{1,2})?"
          defaultValue={v.valor ?? ""}
        />
      </label>
      <label>
        Unidad
        <select
          name="unidad"
          defaultValue={v.unidad ?? "soles"}
          disabled={esUit}
        >
          {Object.entries(unidadesParametro).map(([valor, etiqueta]) => (
            <option key={valor} value={valor}>
              {etiqueta}
            </option>
          ))}
        </select>
      </label>
      {esUit && <input type="hidden" name="unidad" value="soles" />}
      <label className="sm:col-span-2">
        Fuente (norma, resolución o indicación del contador)
        <input
          name="fuente"
          required
          minLength={3}
          maxLength={300}
          defaultValue={v.fuente ?? ""}
        />
      </label>
      <label>
        Fecha de la fuente
        <input
          type="date"
          name="fecha_fuente"
          required
          max={hoy}
          defaultValue={v.fecha_fuente ?? ""}
        />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : `Guardar parámetro de ${anio}`}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioConfirmarParametro({ id }: { id: string }) {
  const [estado, action, pending] = useActionState(confirmarParametro, inicial);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <label>
        Contador que confirmó el valor
        <input
          name="contador"
          required
          minLength={3}
          maxLength={120}
          defaultValue={estado.valores?.contador ?? ""}
        />
      </label>
      <button className="btn" disabled={pending}>
        {pending ? "Confirmando…" : "Marcar como confirmado por el contador"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioRetirarParametro({ id }: { id: string }) {
  const [estado, action, pending] = useActionState(retirarParametro, inicial);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <label>
        Motivo para retirarlo
        <input
          name="motivo"
          required
          minLength={3}
          maxLength={240}
          defaultValue={estado.valores?.motivo ?? ""}
        />
      </label>
      <button className="btn btn-outline" disabled={pending}>
        {pending ? "Retirando…" : "Retirar parámetro"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

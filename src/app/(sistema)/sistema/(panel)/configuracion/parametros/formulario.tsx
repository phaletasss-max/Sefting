"use client";

import { useActionState } from "react";
import { mediosPago, type MedioPago } from "@/lib/sistema/parametros";
import {
  fijarMetodoCosteo,
  guardarParametros,
  registrarSerie,
  type EstadoParametros,
  type EstadoSimple,
  type ValoresParametros,
} from "./actions";

const inicial: EstadoParametros = {
  error: "",
  ok: "",
  intento: 0,
  valores: null,
};

function Mensajes({ estado }: { estado: EstadoSimple }) {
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

export function FormularioParametros({
  datos,
  seriesEntorno,
}: {
  datos: ValoresParametros;
  /** Series de las variables CPE_SERIE_*, que se usan si el campo queda vacío. */
  seriesEntorno: Record<
    "serie_factura" | "serie_boleta" | "serie_nc_factura" | "serie_nc_boleta",
    string
  >;
}) {
  const [estado, action, pending] = useActionState(guardarParametros, inicial);
  const v = estado.valores ?? datos;
  const serie = (
    nombre: keyof typeof seriesEntorno,
    etiqueta: string,
    patron: string,
  ) => (
    <label>
      {etiqueta}{" "}
      <input
        name={nombre}
        defaultValue={v[nombre]}
        maxLength={4}
        pattern={patron}
        placeholder={seriesEntorno[nombre] || "—"}
        autoComplete="off"
        style={{ textTransform: "uppercase" }}
      />
    </label>
  );
  return (
    <form
      key={estado.intento}
      action={action}
      className="erp-form erp-card erp-panel"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Vigencia de una cotización nueva (días){" "}
          <input
            name="vigencia_cotizacion_dias"
            type="number"
            min={1}
            max={365}
            required
            defaultValue={v.vigencia_cotizacion_dias}
          />
        </label>
        <label>
          Tope general de descuento (%, vacío = sin tope){" "}
          <input
            name="descuento_maximo_porcentaje"
            inputMode="decimal"
            pattern="\d{1,3}(\.\d{1,2})?"
            defaultValue={v.descuento_maximo_porcentaje}
          />
        </label>
      </div>
      <fieldset>
        <legend>Formas de pago activas</legend>
        <div className="flex flex-wrap gap-4">
          {(Object.keys(mediosPago) as MedioPago[]).map((m) => (
            <label key={m} className="erp-check">
              <input
                type="checkbox"
                name="medios_pago"
                value={m}
                defaultChecked={v.medios_pago.includes(m)}
              />{" "}
              {mediosPago[m]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Series de comprobantes electrónicos</legend>
        <p className="erp-muted">
          Vacío = se usa la serie de la configuración del servidor (se muestra
          en gris). Una serie nueva debe estar dada de alta en el PSE antes de
          emitir.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          {serie("serie_factura", "Facturas", "[Ff][A-Za-z0-9]{3}")}
          {serie("serie_boleta", "Boletas", "[Bb][A-Za-z0-9]{3}")}
          {serie(
            "serie_nc_factura",
            "Notas de crédito de facturas",
            "[Ff][A-Za-z0-9]{3}",
          )}
          {serie(
            "serie_nc_boleta",
            "Notas de crédito de boletas",
            "[Bb][A-Za-z0-9]{3}",
          )}
        </div>
      </fieldset>
      <div className="flex gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar parámetros"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FijarMetodoCosteo() {
  const [estado, action, pending] = useActionState<EstadoSimple, FormData>(
    fijarMetodoCosteo,
    { error: "", ok: "" },
  );
  return (
    <form action={action} className="erp-form">
      <p className="erp-muted">
        El ERP valoriza el inventario con promedio ponderado móvil. Una vez
        fijado no se cambia a mitad del ejercicio. Confírmalo con tu contador.
      </p>
      <label className="erp-check">
        <input type="checkbox" name="confirmar" value="si" required /> Entiendo
        que el método queda fijo
      </label>
      <div className="flex gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Fijando…" : "Fijar promedio ponderado"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function RegistrarSerie() {
  const [estado, action, pending] = useActionState<EstadoSimple, FormData>(
    registrarSerie,
    { error: "", ok: "" },
  );
  return (
    <form action={action} className="erp-form">
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          Ambiente{" "}
          <select name="ambiente" defaultValue="produccion">
            <option value="produccion">Producción</option>
            <option value="pruebas">Pruebas</option>
          </select>
        </label>
        <label>
          Serie{" "}
          <input
            name="serie"
            required
            maxLength={4}
            pattern="[BbFf][A-Za-z0-9]{3}"
            placeholder="F001"
            style={{ textTransform: "uppercase" }}
          />
        </label>
        <label>
          Siguiente número{" "}
          <input
            name="siguiente"
            type="number"
            min={1}
            max={99999999}
            required
          />
        </label>
      </div>
      <p className="erp-muted">
        Úsalo para seguir la numeración que ya llevabas en el PSE. El
        correlativo solo avanza: no se puede retroceder.
      </p>
      <div className="flex gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar serie"}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

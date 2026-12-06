"use client";

import { useActionState } from "react";
import { mediosAdelanto } from "@/lib/sistema/adelantos";
import { fuentesTipoCambio } from "@/lib/sistema/moneda";
import {
  definirMonedaCotizacion,
  definirMonedaVenta,
  registrarCobroMoneda,
  registrarTipoCambio,
  type EstadoMoneda,
} from "./actions";

const vacio: EstadoMoneda = { error: "", ok: "", valores: null, intento: "" };

function Mensajes({ estado }: { estado: EstadoMoneda }) {
  return (
    <>
      {estado.error && (
        <p role="alert" className="erp-notice">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </>
  );
}

export function FormularioTipoCambio({ hoy }: { hoy: string }) {
  const [estado, action, pending] = useActionState(registrarTipoCambio, vacio);
  const v = estado.valores ?? {};
  return (
    <form action={action} className="erp-form erp-fields">
      <label>
        Fecha
        <input
          type="date"
          name="fecha"
          max={hoy}
          required
          defaultValue={v.fecha ?? hoy}
        />
      </label>
      <label>
        Compra (S/ por US$)
        <input
          name="compra"
          inputMode="decimal"
          required
          maxLength={7}
          defaultValue={v.compra ?? ""}
        />
      </label>
      <label>
        Venta (S/ por US$)
        <input
          name="venta"
          inputMode="decimal"
          required
          maxLength={7}
          defaultValue={v.venta ?? ""}
        />
      </label>
      <label>
        Fuente
        <select name="fuente" defaultValue={v.fuente ?? "sbs"}>
          {Object.entries(fuentesTipoCambio).map(([k, t]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label>
        Motivo (solo si corriges un día ya registrado)
        <input name="motivo" maxLength={240} defaultValue={v.motivo ?? ""} />
      </label>
      <Mensajes estado={estado} />
      <button className="btn" disabled={pending}>
        {pending ? "Guardando…" : "Guardar tipo de cambio"}
      </button>
    </form>
  );
}

export function BotonMonedaVenta({
  venta,
  moneda,
  etiqueta,
}: {
  venta: string;
  moneda: "PEN" | "USD";
  etiqueta: string;
}) {
  const [estado, action, pending] = useActionState(definirMonedaVenta, vacio);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="venta" value={venta} />
      <input type="hidden" name="moneda" value={moneda} />
      <button className="btn btn-outline" disabled={pending}>
        {pending ? "Guardando…" : etiqueta}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function BotonMonedaCotizacion({
  cotizacion,
  moneda,
  etiqueta,
}: {
  cotizacion: string;
  moneda: "PEN" | "USD";
  etiqueta: string;
}) {
  const [estado, action, pending] = useActionState(
    definirMonedaCotizacion,
    vacio,
  );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="cotizacion" value={cotizacion} />
      <input type="hidden" name="moneda" value={moneda} />
      <button className="btn btn-outline" disabled={pending}>
        {pending ? "Guardando…" : etiqueta}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function FormularioCobroMoneda({
  venta,
  intento,
  monedaVenta,
}: {
  venta: string;
  intento: string;
  monedaVenta: "PEN" | "USD";
}) {
  const [estado, action, pending] = useActionState(registrarCobroMoneda, {
    ...vacio,
    intento,
  });
  const v = estado.valores ?? {};
  const k = estado.intento;
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={estado.intento} />
      <input type="hidden" name="venta" value={venta} />
      <label>
        Moneda recibida
        <select
          name="moneda"
          key={"m" + k}
          defaultValue={v.moneda ?? (monedaVenta === "USD" ? "PEN" : "USD")}
        >
          {monedaVenta === "USD" && <option value="PEN">Soles (S/)</option>}
          <option value="USD">Dólares (US$)</option>
        </select>
      </label>
      <label>
        Importe recibido
        <input
          name="importe"
          inputMode="decimal"
          required
          maxLength={13}
          key={"i" + k}
          defaultValue={v.importe ?? ""}
        />
      </label>
      <label>
        Medio
        <select name="medio" key={"d" + k} defaultValue={v.medio ?? "efectivo"}>
          {Object.entries(mediosAdelanto).map(([m, t]) => (
            <option key={m} value={m}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label>
        Referencia
        <input
          name="referencia"
          maxLength={100}
          key={"r" + k}
          defaultValue={v.referencia ?? ""}
        />
      </label>
      <Mensajes estado={estado} />
      <button className="btn" disabled={pending}>
        {pending ? "Registrando…" : "Registrar cobro"}
      </button>
      <p className="erp-muted text-sm">
        Se convierte con el tipo de cambio venta registrado hoy. La diferencia
        de cambio queda anotada en el cobro.
      </p>
    </form>
  );
}

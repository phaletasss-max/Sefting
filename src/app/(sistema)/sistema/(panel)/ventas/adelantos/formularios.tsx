"use client";

import { useActionState } from "react";
import { mediosAdelanto } from "@/lib/sistema/adelantos";
import {
  aplicarAdelanto,
  liberarAdelanto,
  registrarAdelanto,
  type EstadoAdelanto,
  type EstadoSimple,
} from "./actions";

export type DocumentoAdelanto = {
  clave: string;
  etiqueta: string;
};

/** Registro de un adelanto; conserva lo escrito si la base lo rechaza. */
export function FormularioAdelanto({
  documentos,
  intento,
}: {
  documentos: DocumentoAdelanto[];
  intento: string;
}) {
  const [estado, action, pending] = useActionState(registrarAdelanto, {
    error: "",
    ok: "",
    valores: null,
    intento,
  } satisfies EstadoAdelanto);
  const v = estado.valores ?? {};
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="id" value={estado.intento} />
      <label>
        Cotización aprobada u orden de trabajo
        <select
          name="documento"
          required
          defaultValue={v.documento ?? ""}
          key={"doc" + estado.intento}
        >
          <option value="">Elegir documento</option>
          {documentos.map((d) => (
            <option key={d.clave} value={d.clave}>
              {d.etiqueta}
            </option>
          ))}
        </select>
      </label>
      <label>
        Importe (S/)
        <input
          name="importe"
          inputMode="decimal"
          required
          maxLength={13}
          defaultValue={v.importe ?? ""}
          key={"imp" + estado.intento}
        />
      </label>
      <label>
        Medio de pago
        <select
          name="medio"
          defaultValue={v.medio ?? "efectivo"}
          key={"med" + estado.intento}
        >
          {Object.entries(mediosAdelanto).map(([k, t]) => (
            <option key={k} value={k}>
              {t}
            </option>
          ))}
        </select>
      </label>
      <label>
        Referencia (operación o voucher; no se pide en efectivo)
        <input
          name="referencia"
          maxLength={100}
          defaultValue={v.referencia ?? ""}
          key={"ref" + estado.intento}
        />
      </label>
      {estado.error && (
        <p role="alert" className="erp-notice">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
      <button className="btn" disabled={pending || !documentos.length}>
        {pending ? "Registrando…" : "Registrar adelanto"}
      </button>
      <p className="erp-muted text-sm">
        En efectivo necesitas tu turno de caja abierto: el adelanto entra como
        ingreso del turno. Al registrar la venta se aplica solo como cobro.
      </p>
    </form>
  );
}

/** Devolución o saldo a favor de lo disponible (solo administrador). */
export function FormularioLiberar({
  adelanto,
  medio,
  conCliente,
}: {
  adelanto: string;
  medio: string;
  conCliente: boolean;
}) {
  const [estado, action, pending] = useActionState(liberarAdelanto, {
    error: "",
    ok: "",
    valores: null,
  } satisfies EstadoSimple);
  const v = estado.valores ?? {};
  if (estado.ok) return <p role="status">{estado.ok}</p>;
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="adelanto" value={adelanto} />
      <label>
        Qué hacer con lo disponible
        <select name="destino" defaultValue={v.destino ?? "devolucion"}>
          <option value="devolucion">Devolver al cliente</option>
          {conCliente && (
            <option value="saldo_favor">Dejar como saldo a favor</option>
          )}
        </select>
      </label>
      <label>
        Motivo
        <input
          name="motivo"
          required
          minLength={3}
          maxLength={240}
          defaultValue={v.motivo ?? ""}
        />
      </label>
      {medio !== "efectivo" && (
        <label>
          Referencia de la devolución (operación o voucher)
          <input
            name="referencia"
            maxLength={100}
            defaultValue={v.referencia ?? ""}
          />
        </label>
      )}
      {medio === "efectivo" && (
        <p className="erp-muted text-sm">
          La devolución en efectivo sale de tu turno de caja abierto.
        </p>
      )}
      {estado.error && (
        <p role="alert" className="erp-notice">
          {estado.error}
        </p>
      )}
      <button className="btn" disabled={pending}>
        {pending ? "Guardando…" : "Confirmar"}
      </button>
    </form>
  );
}

/** Botón para aplicar un adelanto o saldo a favor a la venta abierta. */
export function BotonAplicarAdelanto({
  adelanto,
  venta,
  etiqueta,
}: {
  adelanto: string;
  venta: string;
  etiqueta: string;
}) {
  const [estado, action, pending] = useActionState(aplicarAdelanto, {
    error: "",
    ok: "",
    valores: null,
  } satisfies EstadoSimple);
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="adelanto" value={adelanto} />
      <input type="hidden" name="venta" value={venta} />
      <button className="btn btn-outline" disabled={pending || !!estado.ok}>
        {pending ? "Aplicando…" : etiqueta}
      </button>
      {estado.error && (
        <span role="alert" className="erp-notice">
          {estado.error}
        </span>
      )}
      {estado.ok && <span role="status">{estado.ok}</span>}
    </form>
  );
}

"use client";

import { useActionState, useState } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import { tiposNotaCredito } from "@/lib/sistema/cpe/pse";
import {
  avisoClienteConRuc,
  sinRestriccion,
  type ComprobantesPermitidos,
} from "@/lib/sistema/comprobantes-regimen";
import {
  consultarComprobante,
  consultarNotaCredito,
  emitirComprobante,
  emitirNotaCredito,
  type EstadoCpe,
  prepararComprobante,
  prepararNotaCredito,
} from "./cpe-actions";

const inicial: EstadoCpe = { error: "", ok: "" };

function Mensajes({ estado }: { estado: EstadoCpe }) {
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

export function PrepararComprobante({
  venta,
  cliente,
  documento,
  permitidos = sinRestriccion,
  credito = false,
}: {
  venta: string;
  cliente: string;
  documento: string | null;
  permitidos?: ComprobantesPermitidos;
  /** PT-09.4: la venta al crédito solo se emite con factura. */
  credito?: boolean;
}) {
  const factura = permitidos.permitidos.includes("factura");
  const [tipo, setTipo] = useState<"boleta" | "factura">(
    factura && (credito || documento?.length === 11) ? "factura" : "boleta",
  );
  const [estado, action, pending] = useActionState(
    prepararComprobante,
    inicial,
  );
  const aviso = avisoClienteConRuc(documento, permitidos.permitidos);
  if (credito && !factura)
    return (
      <p className="erp-notice" role="status">
        La venta al crédito se emite con factura y el régimen actual no la
        permite. Cámbiala a contado para emitir boleta.
      </p>
    );
  return (
    <form action={action} className="erp-form erp-fields">
      <input type="hidden" name="venta" value={venta} />
      {(aviso || (!factura && permitidos.explicacion)) && (
        <p className="erp-notice sm:col-span-2" role="status">
          {aviso ?? permitidos.explicacion}
        </p>
      )}
      <label>
        Tipo
        <select
          name="tipo"
          value={tipo}
          onChange={(e) => setTipo(e.target.value as typeof tipo)}
        >
          {!credito && <option value="boleta">Boleta (DNI)</option>}
          {factura && <option value="factura">Factura (RUC)</option>}
        </select>
      </label>
      <label>
        {tipo === "factura" ? "Razón social" : "Nombre del cliente"}
        <input
          name="receptor"
          required
          minLength={2}
          maxLength={120}
          defaultValue={cliente}
        />
      </label>
      <label>
        {tipo === "factura" ? "RUC" : "DNI"}
        <input
          key={tipo}
          name="documento"
          required
          inputMode="numeric"
          pattern={tipo === "factura" ? "[0-9]{11}" : "[0-9]{8}"}
          maxLength={tipo === "factura" ? 11 : 8}
          defaultValue={
            documento?.length === (tipo === "factura" ? 11 : 8) ? documento : ""
          }
        />
      </label>
      <label>
        Dirección{tipo === "boleta" && " (opcional)"}
        <input
          name="direccion"
          required={tipo === "factura"}
          minLength={tipo === "factura" ? 3 : 0}
          maxLength={200}
        />
      </label>
      <div>
        <button className="btn" disabled={pending}>
          Pasar a facturar como {tipo}
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

export function AccionComprobante({
  venta,
  accion,
}: {
  venta: string;
  accion: "emitir" | "consultar";
}) {
  const [estado, action, pending] = useActionState(
    accion === "emitir" ? emitirComprobante : consultarComprobante,
    inicial,
  );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="venta" value={venta} />
      <button
        className={accion === "emitir" ? "btn" : "btn btn-outline"}
        disabled={pending}
      >
        {pending
          ? "Enviando…"
          : accion === "emitir"
            ? "Enviar a SUNAT"
            : "Consultar estado"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

export function PrepararNotaCredito({ venta }: { venta: string }) {
  const [estado, action, pending] = useActionState(
    prepararNotaCredito,
    inicial,
  );
  return (
    <Desplegable etiqueta="Emitir nota de crédito" etiquetaAbierta="Cancelar">
      <p className="erp-muted text-sm">
        Anula el comprobante completo ante SUNAT. Cuando sea aceptada podrás
        devolver el dinero o anular la venta, que regresa los repuestos al
        almacén.
      </p>
      <form action={action} className="erp-form erp-fields">
        <input type="hidden" name="venta" value={venta} />
        <label>
          Tipo de nota
          <select name="tipo_nota" defaultValue="01">
            {Object.entries(tiposNotaCredito).map(([codigo, nombre]) => (
              <option key={codigo} value={codigo}>
                {codigo} · {nombre}
              </option>
            ))}
          </select>
        </label>
        <label>
          Motivo
          <textarea name="motivo" required minLength={3} maxLength={240} />
        </label>
        <div>
          <button className="btn btn-outline" disabled={pending}>
            {pending ? "Reservando…" : "Reservar nota de crédito"}
          </button>
        </div>
        <Mensajes estado={estado} />
      </form>
    </Desplegable>
  );
}

export function AccionNotaCredito({
  venta,
  accion,
}: {
  venta: string;
  accion: "emitir" | "consultar";
}) {
  const [estado, action, pending] = useActionState(
    accion === "emitir" ? emitirNotaCredito : consultarNotaCredito,
    inicial,
  );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="venta" value={venta} />
      <button
        className={accion === "emitir" ? "btn" : "btn btn-outline"}
        disabled={pending}
      >
        {pending
          ? "Enviando…"
          : accion === "emitir"
            ? "Enviar nota a SUNAT"
            : "Consultar estado de la nota"}
      </button>
      <Mensajes estado={estado} />
    </form>
  );
}

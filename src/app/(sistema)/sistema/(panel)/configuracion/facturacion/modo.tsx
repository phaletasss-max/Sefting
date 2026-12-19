"use client";

import { useActionState } from "react";
import type { ModoEmision } from "@/lib/sistema/emision-manual";
import { cambiarModoEmision, type EstadoPrueba } from "./actions";

const opciones: { valor: ModoEmision; titulo: string; detalle: string }[] = [
  {
    valor: "manual",
    titulo: "Manual en SUNAT",
    detalle:
      "Preparas la boleta o factura en el ERP, la emites con tu Clave SOL en el portal de SUNAT y registras su número y su PDF. No necesita contrato ni configuración.",
  },
  {
    valor: "proveedor",
    titulo: "Proveedor autorizado (API)",
    detalle:
      "El ERP envía el comprobante al proveedor PSE/OSE y recibe el PDF, XML y CDR. Necesita un contrato y las variables de conexión en Vercel.",
  },
];

export function ModoEmisionSunat({
  modo,
  proveedorListo,
}: {
  modo: ModoEmision;
  proveedorListo: boolean;
}) {
  const [resultado, action, pending] = useActionState<EstadoPrueba, FormData>(
    cambiarModoEmision,
    null,
  );
  return (
    <form action={action} className="erp-form" key={modo}>
      <fieldset className="erp-opciones">
        <legend className="sr-only">Modo de emisión</legend>
        {opciones.map((o) => (
          <label key={o.valor} className="erp-opcion">
            <input
              type="radio"
              name="modo"
              value={o.valor}
              defaultChecked={modo === o.valor}
            />
            <span>
              <strong>
                {o.titulo}
                {modo === o.valor && " · en uso"}
              </strong>
              <small>{o.detalle}</small>
              {o.valor === "proveedor" && !proveedorListo && (
                <small>
                  Todavía falta configurar la conexión: si lo eliges ahora, no
                  podrás emitir hasta completarla.
                </small>
              )}
            </span>
          </label>
        ))}
      </fieldset>
      <button className="btn" disabled={pending}>
        {pending ? "Guardando…" : "Guardar modo"}
      </button>
      {resultado && (
        <p
          className={resultado.ok ? undefined : "erp-notice"}
          role={resultado.ok ? "status" : "alert"}
        >
          {resultado.mensaje}
        </p>
      )}
    </form>
  );
}

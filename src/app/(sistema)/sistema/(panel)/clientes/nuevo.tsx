"use client";

import { useActionState } from "react";
import { crearCliente, type EstadoNuevoCliente } from "./actions";

const inicial: EstadoNuevoCliente = { error: "", valores: {} };

/** PT-14.6: cliente sin vehículo, para ventas de mostrador, cotizaciones y facturas. */
export function NuevoCliente() {
  const [estado, action, pending] = useActionState(crearCliente, inicial);
  const v = estado.valores;
  return (
    <form action={action} className="erp-form erp-fields">
      <label>
        Nombre o razón social
        <input
          name="nombre"
          required
          minLength={2}
          maxLength={120}
          defaultValue={v.nombre}
        />
      </label>
      <label>
        DNI o RUC
        <input
          name="documento"
          maxLength={25}
          inputMode="numeric"
          defaultValue={v.documento}
        />
        <small className="erp-muted">El RUC es necesario para factura.</small>
      </label>
      <label>
        Teléfono
        <input
          name="telefono"
          type="tel"
          maxLength={25}
          defaultValue={v.telefono}
        />
      </label>
      <label>
        WhatsApp
        <input
          name="whatsapp"
          type="tel"
          maxLength={25}
          defaultValue={v.whatsapp}
        />
      </label>
      <label>
        Correo
        <input
          name="correo"
          type="email"
          maxLength={254}
          defaultValue={v.correo}
        />
      </label>
      <label>
        Dirección
        <input name="direccion" maxLength={200} defaultValue={v.direccion} />
      </label>
      {estado.error && (
        <p className="erp-notice erp-fila-completa" role="alert">
          {estado.error}
        </p>
      )}
      <div className="erp-fila-completa">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar cliente"}
        </button>
      </div>
    </form>
  );
}

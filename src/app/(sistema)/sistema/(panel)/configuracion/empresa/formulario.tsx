"use client";

import { useActionState } from "react";
import type { ValoresEmpresa } from "@/lib/sistema/empresa-datos";
import {
  guardarEmpresa,
  retirarLogo,
  type EstadoEmpresa,
  type EstadoRetiro,
} from "./actions";

const inicial: EstadoEmpresa = { error: "", ok: "", intento: 0, valores: null };

export function FormularioEmpresa({ datos }: { datos: ValoresEmpresa }) {
  const [estado, action, pending] = useActionState(guardarEmpresa, inicial);
  const v = estado.valores ?? datos;
  const campo = (
    nombre: keyof ValoresEmpresa,
    etiqueta: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label>
      {etiqueta} <input name={nombre} defaultValue={v[nombre]} {...props} />
    </label>
  );
  return (
    <form
      key={estado.intento}
      action={action}
      className="erp-form erp-card erp-panel"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        {campo("nombre", "Razón social", {
          required: true,
          minLength: 3,
          maxLength: 200,
        })}
        {campo("nombre_comercial", "Nombre comercial", {
          required: true,
          minLength: 2,
          maxLength: 120,
        })}
        {campo("ruc", "RUC", {
          required: true,
          inputMode: "numeric",
          pattern: "\\d{11}",
          maxLength: 11,
          autoComplete: "off",
        })}
        {campo("rubro", "Rubro", { required: true, maxLength: 120 })}
        {campo("direccion", "Dirección fiscal", {
          required: true,
          minLength: 5,
          maxLength: 250,
        })}
        {campo("ciudad", "Ciudad", { required: true, maxLength: 120 })}
        {campo("telefono", "Teléfono principal", {
          required: true,
          inputMode: "tel",
          maxLength: 20,
        })}
        {campo("telefono_secundario", "Otro teléfono (opcional)", {
          inputMode: "tel",
          maxLength: 20,
        })}
        {campo("whatsapp", "WhatsApp (51 + celular)", {
          required: true,
          inputMode: "numeric",
          pattern: "519\\d{8}",
          maxLength: 11,
          placeholder: "51987654321",
        })}
        {campo("email", "Correo", {
          required: true,
          type: "email",
          maxLength: 120,
        })}
      </div>
      {campo("eslogan", "Eslogan (se muestra en la web)", {
        required: true,
        maxLength: 160,
      })}
      <label>
        Cuentas bancarias para cotizaciones (opcional){" "}
        <textarea
          name="cuentas_bancarias"
          rows={3}
          maxLength={600}
          defaultValue={v.cuentas_bancarias}
          placeholder="Banco · moneda · número de cuenta · CCI"
        />
      </label>
      <div className="flex gap-2">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar datos"}
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>
  );
}

export function RetirarLogo() {
  const [estado, action, pending] = useActionState<EstadoRetiro, FormData>(
    retirarLogo,
    { error: "", ok: "" },
  );
  return (
    <form action={action} className="erp-form">
      <label>
        Motivo <input name="motivo" required minLength={3} maxLength={300} />
      </label>
      <div className="flex gap-2">
        <button className="btn btn-outline" disabled={pending}>
          {pending ? "Retirando…" : "Usar el logo de respaldo"}
        </button>
      </div>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </form>
  );
}

"use client";

import { useActionState, type ReactNode } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  crearUsuario,
  quitarDobleFactor,
  restablecerContrasena,
  type EstadoCuenta,
} from "./cuentas-actions";

const inicial: EstadoCuenta = { error: "", ok: "", temporal: "" };

/** Resultado de la acción; la contraseña temporal se ve solo aquí, una vez. */
function Resultado({ estado }: { estado: EstadoCuenta }) {
  return (
    <>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && (
        <div role="status">
          <p>{estado.ok}</p>
          {estado.temporal && (
            <p>
              Contraseña temporal:{" "}
              <code className="text-lg font-semibold">{estado.temporal}</code>
            </p>
          )}
        </div>
      )}
    </>
  );
}

/** PT-11.5: crea la cuenta con contraseña temporal; «children» son los campos del perfil. */
export function CrearUsuario({ children }: { children: ReactNode }) {
  const [estado, action, pending] = useActionState(crearUsuario, inicial);
  return (
    <form action={action} className="erp-form erp-fields">
      <label>
        Correo electrónico
        <input
          type="email"
          name="email"
          required
          maxLength={254}
          autoComplete="off"
        />
      </label>
      {children}
      <div>
        <button className="btn" disabled={pending}>
          Crear cuenta
        </button>
      </div>
      <div className="sm:col-span-2">
        <Resultado estado={estado} />
      </div>
    </form>
  );
}

/** Contraseña temporal y verificación en dos pasos de otra persona, con confirmación. */
export function AccionesCuenta({ id, nombre }: { id: string; nombre: string }) {
  const [clave, restablecer, restableciendo] = useActionState(
    restablecerContrasena,
    inicial,
  );
  const [factor, quitar, quitando] = useActionState(quitarDobleFactor, inicial);
  return (
    <div className="space-y-3">
      <Desplegable etiqueta="Contraseña temporal" etiquetaAbierta="Cancelar">
        <form action={restablecer} className="erp-form">
          <input type="hidden" name="id" value={id} />
          <p>
            Para quien olvidó su contraseña. La actual de {nombre} dejará de
            servir y al entrar deberá elegir una nueva.
          </p>
          <div>
            <button className="btn" disabled={restableciendo}>
              Dar contraseña temporal
            </button>
          </div>
        </form>
      </Desplegable>
      <Resultado estado={clave} />
      <Desplegable
        etiqueta="Quitar verificación en dos pasos"
        etiquetaAbierta="Cancelar"
      >
        <form action={quitar} className="erp-form">
          <input type="hidden" name="id" value={id} />
          <p>
            Solo si {nombre} perdió o cambió su celular. Al entrar, la activará
            de nuevo con su aplicación de códigos.
          </p>
          <div>
            <button className="btn" disabled={quitando}>
              Quitar verificación
            </button>
          </div>
        </form>
      </Desplegable>
      <Resultado estado={factor} />
    </div>
  );
}

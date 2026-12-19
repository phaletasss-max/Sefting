"use client";

import { useActionState, useState, type ReactNode } from "react";
import { Desplegable } from "@/components/sistema/desplegable";
import {
  crearInvitacion,
  crearUsuario,
  guardarCuenta,
  quitarDobleFactor,
  restablecerContrasena,
  revocarInvitacion,
  type EstadoCuenta,
} from "./actions";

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

function CopiarEnlace({ enlace }: { enlace: string }) {
  const [copiado, setCopiado] = useState(false);
  return (
    <div className="space-y-2">
      <code className="block break-all">{enlace}</code>
      <button
        type="button"
        className="btn"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(enlace);
            setCopiado(true);
          } catch {
            setCopiado(false);
          }
        }}
      >
        {copiado ? "Enlace copiado" : "Copiar enlace"}
      </button>
    </div>
  );
}

/** PT-11.7: enlace de un solo uso; «children» son la sede y demás campos del servidor. */
export function CrearInvitacion({ children }: { children: ReactNode }) {
  const [estado, action, pending] = useActionState(crearInvitacion, inicial);
  return (
    <form action={action} className="erp-form erp-fields">
      <label>
        ¿Para quién es? (opcional)
        <input name="nota" maxLength={120} placeholder="Ej.: nueva cajera" />
      </label>
      <label>
        Gmail de la persona (opcional)
        <input type="email" name="correo" maxLength={254} autoComplete="off" />
        <small className="erp-muted">
          Si lo escribes, el enlace solo sirve para ese correo.
        </small>
      </label>
      {children}
      <label>
        El enlace dura
        <select name="horas" defaultValue="72">
          <option value="24">1 día</option>
          <option value="72">3 días</option>
          <option value="168">7 días</option>
        </select>
      </label>
      <div className="erp-fila-completa">
        <button className="btn" disabled={pending}>
          {pending ? "Creando…" : "Crear enlace de acceso"}
        </button>
      </div>
      <div className="erp-fila-completa">
        <Resultado estado={estado} />
        {estado.enlace && (
          <CopiarEnlace key={estado.enlace} enlace={estado.enlace} />
        )}
      </div>
    </form>
  );
}

export function AnularInvitacion({ id }: { id: string }) {
  const [estado, action, pending] = useActionState(revocarInvitacion, inicial);
  return (
    <form action={action}>
      <input type="hidden" name="id" value={id} />
      <button className="btn btn-outline" disabled={pending}>
        Anular
      </button>
      <Resultado estado={estado} />
    </form>
  );
}

export function EditarCuenta({
  id,
  children,
}: {
  id: string;
  children: ReactNode;
}) {
  const [estado, action, pending] = useActionState(guardarCuenta, inicial);
  return (
    <form className="erp-form erp-fields" action={action}>
      <input type="hidden" name="id" value={id} />
      {children}
      <div className="erp-fila-completa">
        <button className="btn" disabled={pending}>
          {pending ? "Guardando…" : "Guardar cambios"}
        </button>
        <Resultado estado={estado} />
      </div>
    </form>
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
        etiqueta="Reiniciar Google Authenticator"
        etiquetaAbierta="Cancelar"
      >
        <form action={quitar} className="erp-form">
          <input type="hidden" name="id" value={id} />
          <p>
            Para cuando {nombre} perdió o cambió su celular, o si ya no debe
            usarlo. Si su cuenta lo exige, lo configurará de nuevo al entrar.
          </p>
          <div>
            <button className="btn" disabled={quitando}>
              Quitar el código actual
            </button>
          </div>
        </form>
      </Desplegable>
      <Resultado estado={factor} />
    </div>
  );
}

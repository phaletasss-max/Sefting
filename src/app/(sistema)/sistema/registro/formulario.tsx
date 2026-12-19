"use client";

import { useActionState } from "react";
import { crearMiCuenta, type EstadoRegistro } from "./actions";

const inicial: EstadoRegistro = { error: "", valores: {} };

export function FormularioRegistro({
  codigo,
  correo,
  exigeVerificacion,
}: {
  codigo: string;
  correo: string | null;
  exigeVerificacion: boolean;
}) {
  const [estado, action, pending] = useActionState(crearMiCuenta, inicial);
  const v = estado.valores;
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="codigo" value={codigo} />
      <label>
        Gmail o correo electrónico
        <input
          type="email"
          name="correo"
          required
          maxLength={254}
          autoComplete="username"
          readOnly={!!correo}
          defaultValue={correo ?? v.correo}
        />
      </label>
      <label>
        Nombre
        <input
          name="nombre"
          required
          minLength={2}
          maxLength={60}
          autoComplete="given-name"
          defaultValue={v.nombre}
        />
      </label>
      <label>
        Apellido
        <input
          name="apellido"
          required
          minLength={2}
          maxLength={59}
          autoComplete="family-name"
          defaultValue={v.apellido}
        />
      </label>
      <label>
        Teléfono
        <input
          type="tel"
          name="telefono"
          required
          maxLength={20}
          pattern="[0-9+][0-9 \-]{5,19}"
          autoComplete="tel"
          defaultValue={v.telefono}
        />
      </label>
      <label>
        Contraseña
        <input
          type="password"
          name="password"
          required
          minLength={14}
          maxLength={256}
          autoComplete="new-password"
        />
        <small className="erp-muted">
          Mínimo 14 caracteres. Sirve una frase de varias palabras.
        </small>
      </label>
      <label>
        Repite la contraseña
        <input
          type="password"
          name="confirmacion"
          required
          minLength={14}
          maxLength={256}
          autoComplete="new-password"
        />
      </label>
      {exigeVerificacion ? (
        <p className="erp-notice" role="note">
          Tu cuenta usa Google Authenticator. Ten tu celular a la mano: en el
          siguiente paso escaneas un código QR.
        </p>
      ) : (
        <label>
          Google Authenticator
          <select name="verificacion" defaultValue={v.verificacion || "si"}>
            <option value="si">Configurarlo ahora (más seguro)</option>
            <option value="no">Entrar solo con mi contraseña</option>
          </select>
        </label>
      )}
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      <button className="btn" disabled={pending}>
        {pending ? "Creando cuenta…" : "Crear mi cuenta"}
      </button>
    </form>
  );
}

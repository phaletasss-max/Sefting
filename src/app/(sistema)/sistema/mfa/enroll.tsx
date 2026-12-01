"use client";
import { useState, useTransition } from "react";
import { startTotp, verifyTotp } from "../actions";
export function Enroll() {
  const [setup, setSetup] = useState<{
    id?: string;
    secret?: string;
    error?: boolean;
  }>();
  const [pending, start] = useTransition();
  if (setup?.id)
    return (
      <form action={verifyTotp} className="erp-form">
        <p>Copia la clave en tu aplicación de autenticación.</p>
        <code className="break-all">{setup.secret}</code>
        <input type="hidden" name="factor" value={setup.id} />
        <label>
          Código de seis dígitos
          <input
            name="codigo"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            required
          />
        </label>
        <button className="btn">Activar verificación</button>
      </form>
    );
  return (
    <div className="space-y-3">
      <p>Vincula una aplicación de autenticación para ingresar.</p>
      {setup?.error && <p role="alert">No se pudo iniciar la configuración.</p>}
      <button
        className="btn"
        disabled={pending}
        onClick={() => start(async () => setSetup(await startTotp()))}
      >
        Configurar autenticación
      </button>
    </div>
  );
}

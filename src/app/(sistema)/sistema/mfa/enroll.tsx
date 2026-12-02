"use client";

import Image from "next/image";
import { useState, useTransition } from "react";
import { startTotp, verifyTotp } from "../actions";

export function Enroll() {
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof startTotp>>>();
  const [pending, start] = useTransition();

  if (setup && "id" in setup && setup.id) {
    return (
      <form action={verifyTotp} className="erp-form">
        <ol className="list-decimal space-y-1 pl-5">
          <li>
            Abre Google Authenticator, Microsoft Authenticator u otra app
            compatible.
          </li>
          <li>
            Agrega una cuenta y escanea el QR. Si estás en el mismo dispositivo,
            usa la clave manual.
          </li>
          <li>
            Escribe el código de seis dígitos que muestra la aplicación y pulsa
            Activar verificación.
          </li>
        </ol>

        {setup.qr && (
          <div className="grid justify-items-start gap-2">
            <Image
              unoptimized
              src={setup.qr}
              width={196}
              height={196}
              alt="Código QR para vincular Sefting a tu aplicación de autenticación"
              className="rounded-lg bg-white p-2"
            />
            <a
              href={setup.qr}
              download="sefting-verificacion.svg"
              className="btn btn-outline"
            >
              Descargar QR
            </a>
            <p className="erp-muted text-sm">
              El QR contiene la clave de acceso. Si lo descargas, elimínalo
              después de configurar la aplicación.
            </p>
          </div>
        )}
        <details>
          <summary>Usar clave manual</summary>
          <code className="mt-2 block break-all">{setup.secret}</code>
        </details>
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
  }

  return (
    <div className="space-y-3">
      <p>Vincula una aplicación de autenticación para ingresar.</p>
      {setup && "error" in setup && (
        <p role="alert">No se pudo iniciar la configuración.</p>
      )}
      <button
        className="btn"
        disabled={pending}
        onClick={() => start(async () => setSetup(await startTotp()))}
      >
        {pending ? "Generando QR…" : "Configurar autenticación"}
      </button>
    </div>
  );
}

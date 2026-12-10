"use client";

import { useState, useTransition } from "react";
import { registrarAviso } from "./actions";

/** Abre WhatsApp con el recordatorio y deja constancia del aviso. */
export function BotonAviso({
  mantenimiento,
  href,
}: {
  mantenimiento: string;
  href: string;
}) {
  const [mensaje, setMensaje] = useState("");
  const [pending, startTransition] = useTransition();
  return (
    <>
      <a
        className="btn btn-outline"
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-disabled={pending}
        onClick={(e) => {
          if (pending) {
            e.preventDefault();
            return;
          }
          startTransition(async () => {
            const r = await registrarAviso(mantenimiento);
            setMensaje(r.error || "Intento registrado; envío no confirmado.");
          });
        }}
      >
        Abrir WhatsApp
      </a>
      {mensaje && <span role="status"> {mensaje}</span>}
    </>
  );
}

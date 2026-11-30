"use client";

import Script from "next/script";
import { useRef, useState, type FormEvent } from "react";
import { services } from "@/content/site";

declare global {
  interface Window {
    turnstile?: {
      render(element: HTMLElement, options: { sitekey: string }): string;
      reset(id: string): void;
    };
  }
}

export function AppointmentForm({
  service,
  today,
}: {
  service: string;
  today: string;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [destination, setDestination] = useState("");
  const widget = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string>(null);
  const key = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try {
      const response = await fetch("/api/citas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...Object.fromEntries(fields),
          token: fields.get("cf-turnstile-response") || undefined,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setDestination(result.url);
      if (!result.saved)
        setError(
          "La solicitud no pudo guardarse en el taller. Puedes enviarla por WhatsApp.",
        );
      window.location.assign(result.url);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "No se pudo preparar la cita.",
      );
      if (widgetId.current) window.turnstile?.reset(widgetId.current);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      onSubmit={submit}
      className="grid max-w-2xl gap-4 rounded-xl border border-white/15 bg-panel p-5 sm:grid-cols-2"
    >
      <label>
        Nombre
        <input
          name="nombre"
          autoComplete="name"
          required
          minLength={2}
          maxLength={100}
        />
      </label>
      <label>
        Teléfono
        <input
          name="telefono"
          type="tel"
          autoComplete="tel"
          required
          minLength={7}
          maxLength={22}
        />
      </label>
      <label>
        Placa
        <input
          name="placa"
          required
          pattern="[A-Za-z0-9\\-]{5,10}"
          placeholder="ABC-123"
        />
      </label>
      <label>
        Servicio
        <select name="servicio" required defaultValue={service}>
          <option value="" disabled>
            Elige un servicio
          </option>
          {services.map((item) => (
            <option value={item.slug} key={item.slug}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Fecha preferida
        <input name="fecha" type="date" required min={today} />
      </label>
      <label className="sm:col-span-2">
        Mensaje <span className="text-zinc-300">(opcional)</span>
        <textarea name="mensaje" rows={4} maxLength={600} />
      </label>
      <div hidden>
        <label>
          Sitio web
          <input name="sitio" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {key && (
        <div className="sm:col-span-2">
          <div ref={widget}></div>
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            onReady={() => {
              if (widget.current && !widgetId.current)
                widgetId.current =
                  window.turnstile?.render(widget.current, { sitekey: key }) ??
                  null;
            }}
          />
        </div>
      )}
      <button
        className="btn sm:col-span-2"
        disabled={busy || Boolean(destination)}
      >
        {busy ? "Preparando cita…" : "Continuar a WhatsApp"}
      </button>
      {error && (
        <p role="alert" className="text-acento sm:col-span-2">
          {error}
        </p>
      )}
      {destination && (
        <a className="underline sm:col-span-2" href={destination}>
          Abrir WhatsApp
        </a>
      )}
    </form>
  );
}

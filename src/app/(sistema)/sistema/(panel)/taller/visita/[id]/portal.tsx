"use client";

import { useActionState, useState, useTransition } from "react";
import {
  armarMensaje,
  enlaceWhatsapp,
  type ClavePlantilla,
} from "@/lib/sistema/plantillas";
import {
  emitirEnlacePortal,
  registrarMensaje,
  revocarEnlacePortal,
  type EstadoPortal,
} from "./portal-actions";

const fecha = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium",
  timeZone: "America/Lima",
});

export type EnlacePortalActual = {
  emitido: string;
  vence: string;
  vigente: boolean;
} | null;

export type DatosMensajes = {
  plantillas: { clave: ClavePlantilla; nombre: string; cuerpo: string }[];
  cliente: string;
  placa: string;
  total: string | null;
  whatsapp: string | null;
};

/**
 * PT-25.1, PT-25.3 y PT-26.2 · Enlace del portal (emitir, regenerar, revocar) y mensajes
 * por WhatsApp con las plantillas. El enlace solo se conoce al emitirlo: los mensajes lo
 * incluyen si se acaba de generar; si no, la variable {enlace} se omite.
 */
export function PortalCliente({
  orden,
  visita,
  actual,
  mensajes,
}: {
  orden: string;
  visita: string;
  actual: EnlacePortalActual;
  mensajes: DatosMensajes | null;
}) {
  const [enlace, setEnlace] = useState<{ url: string; vence?: string } | null>(
    null,
  );
  const [r, emitir, emitiendo] = useActionState<EstadoPortal, FormData>(
    async (prev, form) => {
      const res = await emitirEnlacePortal(prev, form);
      setEnlace(res.enlace ? { url: res.enlace, vence: res.vence } : null);
      return res;
    },
    { error: "" },
  );
  const [rv, revocar, revocando] = useActionState<EstadoPortal, FormData>(
    async (prev, form) => {
      const res = await revocarEnlacePortal(prev, form);
      if (res.revocado) setEnlace(null);
      return res;
    },
    { error: "" },
  );
  const [registro, setRegistro] = useState("");
  const [registrando, startTransition] = useTransition();
  const pending = emitiendo || revocando;
  const abrir = (clave: ClavePlantilla, nombre: string) =>
    startTransition(async () => {
      const res = await registrarMensaje(orden, clave);
      setRegistro(
        res.error || `Intento de «${nombre}» registrado; envío no confirmado.`,
      );
    });
  return (
    <section className="erp-panel erp-card">
      <h2>Portal y mensajes al cliente</h2>
      <p className="erp-muted">
        El cliente ve el estado, la fecha estimada y el avance de la orden, sin
        importes ni notas internas. El enlace vence 30 días después de la
        entrega. Generar otro anula el anterior.
      </p>
      <p>
        {actual
          ? actual.vigente
            ? `Enlace activo, emitido el ${fecha.format(new Date(actual.emitido))}; vence el ${fecha.format(new Date(actual.vence))}.`
            : `El último enlace venció el ${fecha.format(new Date(actual.vence))}.`
          : "Sin enlace activo."}
      </p>
      <div className="flex flex-wrap gap-2">
        <form action={emitir}>
          <input type="hidden" name="orden" value={orden} />
          <input type="hidden" name="visita" value={visita} />
          <button className="btn" disabled={pending}>
            {emitiendo
              ? "Generando…"
              : actual
                ? "Regenerar enlace"
                : "Generar enlace del portal"}
          </button>
        </form>
        {actual && (
          <form action={revocar}>
            <input type="hidden" name="orden" value={orden} />
            <input type="hidden" name="visita" value={visita} />
            <button className="btn btn-outline" disabled={pending}>
              {revocando ? "Revocando…" : "Revocar enlace"}
            </button>
          </form>
        )}
      </div>
      {(r.error || rv.error) && (
        <p className="erp-notice" role="alert">
          {r.error || rv.error}
        </p>
      )}
      {rv.revocado && !enlace && <p role="status">Enlace revocado.</p>}
      {enlace && (
        <label>
          Enlace (se muestra una sola vez
          {enlace.vence
            ? `; vence a más tardar el ${fecha.format(new Date(enlace.vence))}`
            : ""}
          )
          <input
            value={enlace.url}
            readOnly
            onFocus={(e) => e.target.select()}
          />
        </label>
      )}
      {mensajes && (
        <>
          <h3>Abrir mensaje en WhatsApp</h3>
          <p className="erp-muted">
            El registro acredita el intento de apertura, no el envío ni la
            entrega. Confirma el envío en WhatsApp.
          </p>
          {!mensajes.whatsapp ? (
            <p className="erp-muted">
              El cliente no tiene WhatsApp registrado. Agrégalo en su ficha
              (Contacto y etiquetas).
            </p>
          ) : (
            <>
              <p className="erp-muted">
                {enlace
                  ? "Los mensajes incluyen el enlace recién generado."
                  : "Genera el enlace antes si el mensaje debe llevarlo."}
              </p>
              <div className="flex flex-wrap gap-2">
                {mensajes.plantillas.map((p) => {
                  const href = enlaceWhatsapp(
                    mensajes.whatsapp,
                    armarMensaje(p.cuerpo, {
                      cliente: mensajes.cliente,
                      placa: mensajes.placa,
                      total: mensajes.total ?? undefined,
                      enlace: enlace?.url,
                    }),
                  );
                  return href ? (
                    <a
                      key={p.clave}
                      className="btn btn-outline"
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-disabled={registrando}
                      onClick={(e) => {
                        if (registrando) {
                          e.preventDefault();
                          return;
                        }
                        abrir(p.clave, p.nombre);
                      }}
                    >
                      {p.nombre}
                    </a>
                  ) : null;
                })}
              </div>
              {registro && <p role="status">{registro}</p>}
            </>
          )}
        </>
      )}
    </section>
  );
}

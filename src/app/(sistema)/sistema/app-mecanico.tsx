"use client";

import { useEffect, useState } from "react";

const sw = "/sistema/sw.js";

/** Borra las páginas guardadas por la app del mecánico en este navegador. */
async function borrarPaginas() {
  if (!("caches" in window)) return;
  const claves = await caches.keys();
  await Promise.all(
    claves
      .filter((k) => k.startsWith("sefting-paginas-"))
      .map((k) => caches.delete(k)),
  );
}

/**
 * PT-30.1 · Con sesión de mecánico registra el service worker (app instalable con «Mis órdenes»
 * sin señal) y avisa cuando no hay conexión. Con otro rol lo desinstala y borra lo guardado.
 */
export function AppMecanico({ activa }: { activa: boolean }) {
  const [sinSenal, setSinSenal] = useState(false);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    if (activa) {
      navigator.serviceWorker
        .register(sw, { scope: "/sistema/" })
        .catch(() => undefined);
      return;
    }
    navigator.serviceWorker
      .getRegistrations()
      .then((rs) =>
        Promise.all(
          rs
            .filter((r) => r.active?.scriptURL.endsWith(sw))
            .map((r) => r.unregister()),
        ),
      )
      .then(borrarPaginas)
      .catch(() => undefined);
  }, [activa]);
  useEffect(() => {
    if (!activa) return;
    const actualizar = () => setSinSenal(!navigator.onLine);
    actualizar();
    window.addEventListener("online", actualizar);
    window.addEventListener("offline", actualizar);
    return () => {
      window.removeEventListener("online", actualizar);
      window.removeEventListener("offline", actualizar);
    };
  }, [activa]);
  if (!activa || !sinSenal) return null;
  return (
    <p className="erp-notice" role="status">
      Sin conexión: estás viendo la última copia guardada. Los cambios se podrán
      registrar cuando vuelva la señal.
    </p>
  );
}

/** En el inicio de sesión: borra las páginas guardadas (cerrar sesión o sesión vencida). */
export function LimpiarAppMecanico() {
  useEffect(() => {
    navigator.serviceWorker?.controller?.postMessage("limpiar");
    borrarPaginas().catch(() => undefined);
  }, []);
  return null;
}

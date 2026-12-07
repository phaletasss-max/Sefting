"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  eventoCola,
  loteCola,
  pendientes,
  quitar,
} from "@/lib/sistema/cola-sin-conexion";
import { sincronizarOperaciones } from "./sin-conexion-actions";

type Conflicto = { descripcion: string; mensaje: string };

/**
 * PT-30.2 · Muestra cuántos cambios esperan señal y los envía solos al reconectarse (o al abrir la
 * vista). Los que no se pudieron aplicar se listan con el motivo hasta que el mecánico los lee.
 */
export function SincronizarCola({ usuario }: { usuario: string }) {
  const router = useRouter();
  const [pendiente, setPendiente] = useState(0);
  const [conflictos, setConflictos] = useState<Conflicto[]>([]);
  const [aviso, setAviso] = useState("");
  const enviando = useRef(false);

  const enviar = useCallback(async () => {
    if (!("indexedDB" in window)) return;
    let ops = await pendientes(usuario).catch(() => []);
    setPendiente(ops.length);
    if (!ops.length || !navigator.onLine || enviando.current) return;
    enviando.current = true;
    let cambios = false;
    try {
      while (ops.length && navigator.onLine) {
        const r = await sincronizarOperaciones(ops.slice(0, loteCola));
        await quitar(r.procesadas);
        if (r.conflictos.length) setConflictos((c) => [...c, ...r.conflictos]);
        cambios ||= r.procesadas.length > 0;
        setAviso(r.error);
        if (r.error || !r.procesadas.length) break;
        ops = await pendientes(usuario);
      }
    } catch {
      setAviso("Sin señal: los cambios se enviarán cuando vuelva.");
    } finally {
      enviando.current = false;
      setPendiente((await pendientes(usuario).catch(() => [])).length);
      if (cambios) router.refresh();
    }
  }, [usuario, router]);

  useEffect(() => {
    const disparar = () => void enviar();
    disparar();
    window.addEventListener("online", disparar);
    window.addEventListener(eventoCola, disparar);
    return () => {
      window.removeEventListener("online", disparar);
      window.removeEventListener(eventoCola, disparar);
    };
  }, [enviar]);

  return (
    <>
      {pendiente > 0 && (
        <p className="erp-notice" role="status">
          {pendiente === 1
            ? "1 cambio guardado en el celular"
            : `${pendiente} cambios guardados en el celular`}
          ; se enviará{pendiente === 1 ? "" : "n"} al volver la señal.
          {aviso && <> {aviso}</>}
        </p>
      )}
      {conflictos.length > 0 && (
        <div className="erp-notice" role="alert">
          <p>
            <strong>
              Estos cambios hechos sin señal no se registraron porque la orden
              cambió mientras tanto:
            </strong>
          </p>
          <ul>
            {conflictos.map((c, i) => (
              <li key={i}>
                {c.descripcion}: {c.mensaje}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => setConflictos([])}
          >
            Entendido
          </button>
        </div>
      )}
    </>
  );
}

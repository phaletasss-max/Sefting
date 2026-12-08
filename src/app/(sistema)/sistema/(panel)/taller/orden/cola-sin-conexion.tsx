"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  archivoDe,
  eventoCola,
  loteCola,
  marcarSubida,
  pendientes,
  quitar,
  type OperacionCola,
} from "@/lib/sistema/cola-sin-conexion";
import { subirFotoEvidencia } from "../evidencias-actions";
import { sincronizarOperaciones } from "./sin-conexion-actions";

type Conflicto = { descripcion: string; mensaje: string };

function formularioFoto(op: OperacionCola, archivo: Blob) {
  const datos = new FormData();
  datos.set("vehiculo", op.vehiculo ?? "");
  datos.set(
    "foto",
    new File([archivo], "foto.jpg", { type: archivo.type || "image/jpeg" }),
  );
  return datos;
}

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
        // Las fotos de avance se suben primero; la operación lleva luego solo su ruta.
        const lote: OperacionCola[] = [];
        for (const op of ops.slice(0, loteCola)) {
          if (op.tipo !== "foto" || op.fotos) {
            lote.push(op);
            continue;
          }
          const archivo = await archivoDe(op.id);
          const subida = archivo
            ? await subirFotoEvidencia(formularioFoto(op, archivo))
            : { error: "La foto ya no estaba guardada en el celular." };
          if ("error" in subida && subida.error) {
            await quitar([op.id]);
            setConflictos((c) => [
              ...c,
              { descripcion: op.descripcion, mensaje: subida.error },
            ]);
            continue;
          }
          if ("ruta" in subida && subida.ruta)
            lote.push(await marcarSubida(op, subida.ruta));
        }
        if (!lote.length) {
          ops = await pendientes(usuario);
          continue;
        }
        const r = await sincronizarOperaciones(lote);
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

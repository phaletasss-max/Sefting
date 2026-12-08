"use client";

import { useState, type ChangeEvent } from "react";
import { encolar, nuevaOperacion } from "@/lib/sistema/cola-sin-conexion";
import { maxFotoBytes } from "@/lib/sistema/evidencias";
import { reducirFoto } from "../captura-fotos";

/**
 * PT-30.2 · Foto de avance desde el celular del mecánico. Siempre pasa por la cola local: con
 * señal se envía en el momento y sin señal queda guardada hasta reconectarse.
 */
export function FotoAvance({
  orden,
  vehiculo,
  usuario,
  placa,
}: {
  orden: string;
  vehiculo: string;
  usuario: string;
  placa: string;
}) {
  const [mensaje, setMensaje] = useState("");
  const [ocupado, setOcupado] = useState(false);
  async function elegir(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    e.target.value = "";
    if (!archivo) return;
    if (!archivo.type.startsWith("image/")) {
      setMensaje("Elige una foto.");
      return;
    }
    setOcupado(true);
    try {
      const reducida = await reducirFoto(archivo);
      if (reducida.size > maxFotoBytes) {
        setMensaje("La foto debe pesar hasta 8 MB.");
        return;
      }
      await encolar(
        nuevaOperacion({
          usuario,
          tipo: "foto",
          tarea: null,
          orden,
          texto: null,
          vehiculo,
          descripcion: `Foto de avance de ${placa}`.slice(0, 200),
        }),
        reducida,
      );
      setMensaje(
        navigator.onLine
          ? "Foto guardada; enviándola…"
          : "Foto guardada en el celular; se enviará al volver la señal.",
      );
    } catch {
      setMensaje("No se pudo guardar la foto en el celular.");
    } finally {
      setOcupado(false);
    }
  }
  return (
    <div className="erp-form mt-3">
      <label className="btn btn-outline">
        {ocupado ? "Guardando…" : "Tomar foto de avance"}
        <input
          type="file"
          accept="image/*"
          capture="environment"
          className="sr-only"
          onChange={elegir}
          disabled={ocupado}
        />
      </label>
      {mensaje && (
        <p className="erp-muted text-sm" role="status">
          {mensaje}
        </p>
      )}
    </div>
  );
}

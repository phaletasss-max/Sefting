"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  abrirConteo,
  anularConteo,
  aprobarConteo,
  cerrarConteo,
  registrarLectura,
  type EstadoConteo,
} from "./actions";

const inicial: EstadoConteo = { error: "", ok: "", lecturas: 0 };

function Avisos({ estado }: { estado: EstadoConteo }) {
  return (
    <>
      {estado.error && (
        <p className="erp-notice" role="alert">
          {estado.error}
        </p>
      )}
      {estado.ok && <p role="status">{estado.ok}</p>}
    </>
  );
}

export function FormularioApertura({
  solicitud,
  almacenes,
  categorias,
}: {
  solicitud: string;
  almacenes: { codigo: string; nombre: string }[];
  categorias: string[];
}) {
  const [id] = useState(solicitud);
  const [estado, abrir, abriendo] = useActionState(abrirConteo, inicial);
  return (
    <form action={abrir} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <label>
        Almacén{" "}
        <select name="almacen" required>
          {almacenes.map((a) => (
            <option key={a.codigo} value={a.codigo}>
              {a.nombre}
            </option>
          ))}
        </select>
      </label>
      <label>
        Categoría (opcional){" "}
        <select name="categoria" defaultValue="">
          <option value="">Todo el almacén</option>
          {categorias.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </label>
      <label>
        Nota <input name="nota" maxLength={240} />
      </label>
      <div>
        <button className="btn" disabled={abriendo}>
          {abriendo ? "Abriendo…" : "Abrir conteo"}
        </button>
      </div>
      <Avisos estado={estado} />
    </form>
  );
}

/**
 * Captura rápida: el lector de código de barras escribe el código y envía Enter.
 * Tras cada lectura el campo se limpia y recupera el foco para la siguiente.
 */
export function CapturaConteo({ id }: { id: string }) {
  const [estado, registrar, registrando] = useActionState(
    registrarLectura,
    inicial,
  );
  const codigo = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (codigo.current) {
      codigo.current.value = "";
      codigo.current.focus();
    }
  }, [estado]);
  return (
    <form action={registrar} className="erp-form erp-fields">
      <input type="hidden" name="id" value={id} />
      <label>
        Código de barras, SKU o código{" "}
        <input
          ref={codigo}
          name="codigo"
          required
          maxLength={250}
          autoComplete="off"
          autoFocus
          enterKeyHint="send"
        />
      </label>
      <label>
        Cantidad{" "}
        <input
          name="cantidad"
          type="number"
          min="0"
          step="0.0001"
          required
          defaultValue="1"
        />
      </label>
      <label>
        Modo{" "}
        <select name="modo" defaultValue="sumar">
          <option value="sumar">Sumar a lo contado (lector)</option>
          <option value="reemplazar">Reemplazar lo contado</option>
        </select>
      </label>
      <div>
        <button className="btn" disabled={registrando}>
          Registrar
        </button>
      </div>
      <div aria-live="polite">
        <Avisos estado={estado} />
      </div>
    </form>
  );
}

export function CerrarConteo({
  id,
  pendientes,
}: {
  id: string;
  pendientes: number;
}) {
  const [estado, cerrar, cerrando] = useActionState(cerrarConteo, inicial);
  return (
    <form action={cerrar} className="erp-form">
      <input type="hidden" name="id" value={id} />
      {pendientes > 0 && (
        <label>
          <input type="checkbox" name="pendientes" value="si" required /> Los{" "}
          {pendientes} repuestos sin contar no están en el almacén (se cuentan
          como cero)
        </label>
      )}
      <div>
        <button className="btn" disabled={cerrando}>
          Cerrar captura
        </button>
      </div>
      <Avisos estado={estado} />
    </form>
  );
}

export function AprobarConteo({ id }: { id: string }) {
  const [estado, aprobar, aprobando] = useActionState(aprobarConteo, inicial);
  return (
    <form action={aprobar} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <p className="erp-muted">
        Se registra un ajuste por cada diferencia, valorizado al costo promedio.
      </p>
      <div>
        <button className="btn" disabled={aprobando}>
          {aprobando ? "Aprobando…" : "Aprobar y ajustar stock"}
        </button>
      </div>
      <Avisos estado={estado} />
    </form>
  );
}

export function AnularConteo({ id }: { id: string }) {
  const [estado, anular, anulando] = useActionState(anularConteo, inicial);
  return (
    <form action={anular} className="erp-form">
      <input type="hidden" name="id" value={id} />
      <label>
        Motivo <input name="motivo" required minLength={3} maxLength={240} />
      </label>
      <div>
        <button className="btn btn-outline" disabled={anulando}>
          Anular conteo
        </button>
      </div>
      <Avisos estado={estado} />
    </form>
  );
}

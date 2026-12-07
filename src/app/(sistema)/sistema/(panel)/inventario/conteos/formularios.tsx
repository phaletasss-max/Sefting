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
  const codigo = useRef<HTMLInputElement>(null);
  const bloqueo = useRef(false);
  const [valor, setValor] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [modo, setModo] = useState("sumar");
  const [estado, registrar, registrando] = useActionState(
    async (anterior: EstadoConteo, form: FormData) => {
      let siguiente: EstadoConteo;
      try {
        siguiente = await registrarLectura(anterior, form);
      } catch {
        siguiente = {
          error:
            "No se confirmó la lectura. Actualiza y verifica la cantidad antes de repetir.",
          ok: "",
          lecturas: anterior.lecturas,
          incierta: true,
        };
      }
      if (siguiente.ok && !siguiente.incierta) {
        setValor("");
        setCantidad("1");
        setModo("sumar");
      }
      return siguiente;
    },
    inicial,
  );
  useEffect(() => {
    if (!registrando) {
      bloqueo.current = false;
      if (!estado.incierta) codigo.current?.focus();
    }
  }, [registrando, estado]);
  // El estado de React conserva el código ante una validación rechazada.
  // Se libera únicamente tras la respuesta, nunca se encolan lecturas.
  return (
    <form
      action={registrar}
      onSubmit={(e) => {
        if (bloqueo.current || registrando || estado.incierta) {
          e.preventDefault();
          return;
        }
        bloqueo.current = true;
      }}
      className="erp-form erp-fields"
    >
      <input type="hidden" name="id" value={id} />
      <label>
        Código de barras, SKU o código
        <input
          ref={codigo}
          name="codigo"
          required
          maxLength={250}
          autoComplete="off"
          autoFocus
          enterKeyHint="send"
          value={valor}
          readOnly={registrando || estado.incierta}
          onChange={(e) => setValor(e.target.value)}
        />
      </label>
      <label>
        Cantidad
        <input
          name="cantidad"
          type="number"
          min={modo === "sumar" ? "0.0001" : "0"}
          step="0.0001"
          max="9999999999"
          required
          value={cantidad}
          readOnly={registrando || estado.incierta}
          onChange={(e) => setCantidad(e.target.value)}
        />
      </label>
      <label>
        Modo
        <select
          name="modo"
          value={modo}
          onChange={(e) => {
            if (!bloqueo.current && !estado.incierta) setModo(e.target.value);
          }}
          aria-disabled={registrando || estado.incierta}
        >
          <option value="sumar">Sumar a lo contado (lector)</option>
          <option value="reemplazar">Reemplazar lo contado</option>
        </select>
      </label>
      <div>
        <button className="btn" disabled={registrando || estado.incierta}>
          {registrando ? "Registrando…" : "Registrar"}
        </button>
      </div>
      <p className="erp-muted">
        Espera la confirmación de cada lectura antes de escanear otra. En caso
        de error, verifica la cantidad en la tabla.
      </p>
      <div aria-live="polite">
        <Avisos estado={estado} />
        <p>Lecturas confirmadas en esta sesión: {estado.lecturas}</p>
      </div>
      {estado.incierta && (
        <button
          type="button"
          className="btn btn-outline"
          onClick={() => window.location.reload()}
        >
          Actualizar y verificar conteo
        </button>
      )}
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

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
import {
  lecturaConteo,
  lecturaIdempotente,
  mismaLectura,
} from "@/lib/sistema/lectura-conteo";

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
  const [aviso, setAviso] = useState("");
  const clave = `sefting:conteo:pendiente:${id}`;
  const [estado, registrar, registrando] = useActionState(
    async (anterior: EstadoConteo, form: FormData) => {
      const entrada = lecturaConteo.safeParse(Object.fromEntries(form));
      if (!entrada.success)
        return { ...anterior, error: "Revisa los datos de la lectura.", ok: "" };
      let siguiente: EstadoConteo;
      let repetida = false;
      try {
        const guardada = sessionStorage.getItem(clave);
        const pendiente = guardada
          ? lecturaIdempotente.parse(JSON.parse(guardada))
          : null;
        repetida = pendiente !== null;
        if (pendiente && !mismaLectura(pendiente, entrada.data))
          return {
            error: "Recupera la lectura pendiente antes de registrar otra.",
            ok: "",
            lecturas: anterior.lecturas,
          };
        const solicitud = pendiente?.solicitud ?? crypto.randomUUID();
        sessionStorage.setItem(
          clave,
          JSON.stringify({ ...entrada.data, solicitud }),
        );
        form.set("solicitud", solicitud);
        siguiente = await registrarLectura(anterior, form);
        if (siguiente.ok || (!siguiente.incierta && !repetida))
          sessionStorage.removeItem(clave);
        else if (!siguiente.incierta)
          siguiente = { ...siguiente, incierta: true };
      } catch {
        siguiente = {
          error:
            "No se confirmó la lectura. Recupera la solicitud pendiente y verifica antes de registrar otra.",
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
        if (bloqueo.current || registrando) {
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
        <button className="btn" disabled={registrando}>
          {registrando
            ? "Registrando…"
            : estado.incierta
              ? "Reintentar misma lectura"
              : "Registrar"}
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
      <button
        type="button"
        className="btn btn-outline"
        disabled={registrando}
        onClick={() => {
          try {
            const guardada = sessionStorage.getItem(clave);
            if (!guardada) {
              setAviso("No hay una lectura pendiente en esta pestaña.");
              return;
            }
            const p = lecturaIdempotente.parse(JSON.parse(guardada));
            if (p.id !== id) throw new Error("Conteo distinto");
            setValor(p.codigo);
            setCantidad(p.cantidad);
            setModo(p.modo);
            setAviso("Lectura recuperada. Pulsa Registrar para confirmar la misma solicitud.");
          } catch {
            setAviso("No se pudo recuperar la lectura. Verifica el conteo antes de continuar.");
          }
        }}
      >
        Recuperar lectura pendiente
      </button>
      <button
        type="button"
        className="btn btn-outline"
        disabled={registrando}
        onClick={() => {
          if (!window.confirm("¿Verificaste el conteo y resolviste la lectura pendiente? No se volverá a enviar esa solicitud.")) return;
          try {
            sessionStorage.removeItem(clave);
            window.location.reload();
          } catch {
            setAviso("No se pudo borrar la solicitud local.");
          }
        }}
      >
        Descartar pendiente tras verificar
      </button>
      {aviso && <p role="status">{aviso}</p>}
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

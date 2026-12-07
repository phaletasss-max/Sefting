"use client";

import { useActionState, useEffect, useState } from "react";
import type { EstadoOrden } from "./actions";
import { Mensajes } from "./formularios";
import { cronometroTarea } from "./tareas-actions";
import {
  encolar,
  nuevaOperacion,
  sinSenal,
} from "@/lib/sistema/cola-sin-conexion";

const inicial: EstadoOrden = { error: "", ok: "", valores: null, intento: 0 };

function reloj(segundos: number) {
  const s = Math.max(0, Math.floor(segundos));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Tiempo de la tarea; si el cronómetro corre, avanza cada segundo. */
function Tiempo({
  segundos,
  activoDesde,
}: {
  segundos: number;
  activoDesde: string | null;
}) {
  // «segundos» llega calculado por la base al cargar; aquí solo se suma lo que pasa desde entonces.
  const [base] = useState(() => Date.now());
  const [ahora, setAhora] = useState(base);
  useEffect(() => {
    if (!activoDesde) return;
    const id = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(id);
  }, [activoDesde]);
  const extra = activoDesde ? (ahora - base) / 1000 : 0;
  return (
    <span className="font-mono text-lg" aria-live="off">
      {reloj(segundos + extra)}
    </span>
  );
}

const etiquetaAccion = {
  iniciar: "Iniciar",
  pausar: "Pausar",
  terminar: "Terminar",
} as const;
type Accion = keyof typeof etiquetaAccion;
type Local = { segundos: number; activo: boolean; terminada: boolean };

/**
 * Botones grandes para el celular: iniciar, pausar y terminar una tarea. Sin señal (PT-30.2) la
 * operación se guarda en el celular con su hora y el cronómetro sigue en pantalla.
 */
export function Cronometro({
  tarea,
  visita,
  descripcion,
  usuario,
  segundos,
  activoDesde,
  minutosEstandar,
}: {
  tarea: string;
  visita: string;
  descripcion: string;
  usuario?: string;
  segundos: number;
  activoDesde: string | null;
  minutosEstandar: number;
}) {
  const [local, setLocal] = useState<Local | null>(null);
  const [desde, setDesde] = useState(() => Date.now());
  const efectivo = local ?? {
    segundos,
    activo: !!activoDesde,
    terminada: false,
  };
  const guardarLocal = async (
    previo: EstadoOrden,
    accion: Accion,
  ): Promise<EstadoOrden> => {
    const siguiente = { ...previo, valores: null, intento: previo.intento + 1 };
    try {
      await encolar(
        nuevaOperacion({
          usuario: usuario!,
          tipo: accion,
          tarea,
          orden: null,
          texto: null,
          descripcion: `${etiquetaAccion[accion]} «${descripcion}»`.slice(
            0,
            200,
          ),
        }),
      );
    } catch {
      return {
        ...siguiente,
        ok: "",
        error: "No hay señal y no se pudo guardar en el celular.",
      };
    }
    const ahora = Date.now();
    setLocal({
      segundos:
        efectivo.segundos + (efectivo.activo ? (ahora - desde) / 1000 : 0),
      activo: accion === "iniciar",
      terminada: accion === "terminar",
    });
    setDesde(ahora);
    return {
      ...siguiente,
      error: "",
      ok: "Guardado en el celular; se enviará al volver la señal.",
    };
  };
  const [estado, action, pending] = useActionState(
    async (previo: EstadoOrden, form: FormData) => {
      const accion = form.get("accion");
      const offline =
        !!usuario &&
        (accion === "iniciar" || accion === "pausar" || accion === "terminar");
      if (offline && sinSenal()) return guardarLocal(previo, accion);
      try {
        return await cronometroTarea(previo, form);
      } catch (e) {
        // La red se cayó durante el envío: se guarda para enviarlo después.
        if (offline) return guardarLocal(previo, accion);
        throw e;
      }
    },
    inicial,
  );
  if (efectivo.terminada)
    return (
      <div className="erp-form">
        <p>
          <strong>Tarea terminada</strong>{" "}
          <span className="erp-muted text-sm">(pendiente de enviar)</span>
        </p>
        <Mensajes estado={estado} />
      </div>
    );
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="tarea" value={tarea} />
      <input type="hidden" name="visita" value={visita} />
      <p>
        <Tiempo
          key={`${efectivo.segundos}-${efectivo.activo}-${desde}`}
          segundos={efectivo.segundos}
          activoDesde={efectivo.activo ? "activo" : null}
        />{" "}
        <span className="erp-muted text-sm">
          de {minutosEstandar} min estándar
        </span>
      </p>
      <div className="erp-acciones-desplegables">
        {efectivo.activo ? (
          <button
            className="btn"
            name="accion"
            value="pausar"
            disabled={pending}
          >
            Pausar
          </button>
        ) : (
          <button
            className="btn"
            name="accion"
            value="iniciar"
            disabled={pending}
          >
            {efectivo.segundos > 0 ? "Continuar" : "Iniciar"}
          </button>
        )}
        <button
          className="btn btn-outline"
          name="accion"
          value="terminar"
          disabled={pending}
        >
          Terminar tarea
        </button>
      </div>
      <Mensajes estado={estado} />
    </form>
  );
}

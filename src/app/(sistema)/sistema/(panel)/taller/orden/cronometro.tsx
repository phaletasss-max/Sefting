"use client";

import { useActionState, useEffect, useState } from "react";
import type { EstadoOrden } from "./actions";
import { Mensajes } from "./formularios";
import { cronometroTarea } from "./tareas-actions";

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

/** Botones grandes para el celular: iniciar, pausar y terminar una tarea. */
export function Cronometro({
  tarea,
  visita,
  segundos,
  activoDesde,
  minutosEstandar,
}: {
  tarea: string;
  visita: string;
  segundos: number;
  activoDesde: string | null;
  minutosEstandar: number;
}) {
  const [estado, action, pending] = useActionState(cronometroTarea, inicial);
  return (
    <form action={action} className="erp-form">
      <input type="hidden" name="tarea" value={tarea} />
      <input type="hidden" name="visita" value={visita} />
      <p>
        <Tiempo
          key={`${segundos}-${activoDesde}`}
          segundos={segundos}
          activoDesde={activoDesde}
        />{" "}
        <span className="erp-muted text-sm">
          de {minutosEstandar} min estándar
        </span>
      </p>
      <div className="erp-acciones-desplegables">
        {activoDesde ? (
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
            {segundos > 0 ? "Continuar" : "Iniciar"}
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

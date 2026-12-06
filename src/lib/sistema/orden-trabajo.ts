/** Estados de la orden de trabajo (PT-21.2), en el orden del tablero. */
export const estadosOrden = [
  "pendiente",
  "en_diagnostico",
  "esperando_aprobacion",
  "esperando_repuestos",
  "en_reparacion",
  "control_calidad",
  "terminado",
  "entregado",
  "cancelado",
] as const;
export type EstadoOrdenTrabajo = (typeof estadosOrden)[number];

export const etiquetasOrden: Record<EstadoOrdenTrabajo, string> = {
  pendiente: "Pendiente",
  en_diagnostico: "En diagnóstico",
  esperando_aprobacion: "Esperando aprobación",
  esperando_repuestos: "Esperando repuestos",
  en_reparacion: "En reparación",
  control_calidad: "Control de calidad",
  terminado: "Terminado",
  entregado: "Entregado",
  cancelado: "Cancelado",
};

export function esEstadoOrden(valor: unknown): valor is EstadoOrdenTrabajo {
  return (
    typeof valor === "string" &&
    (estadosOrden as readonly string[]).includes(valor)
  );
}

type Rol = "admin" | "vendedor" | "mecanico" | "caja" | "almacen";
export type Transicion = {
  estado: EstadoOrdenTrabajo;
  boton: string;
  /** La base exige una nota para esta transición. */
  nota?: string;
};

/**
 * Cambios de estado que se ofrecen en pantalla con cambiar_estado_ot.
 * Es una ayuda visual: la base valida la transición y el rol de nuevo.
 * «enProceso»: la visita ya tiene mecánico asignado y orden generada.
 */
export function transicionesOrden(
  estado: string,
  rol: Rol,
  { asignado = false, enProceso = false } = {},
): Transicion[] {
  const supervisa = rol === "admin" || rol === "vendedor";
  if (!supervisa && !(rol === "mecanico" && asignado)) return [];
  switch (estado) {
    case "pendiente":
      return [{ estado: "en_diagnostico", boton: "Iniciar diagnóstico" }];
    case "en_reparacion":
      return [
        {
          estado: "esperando_repuestos",
          boton: "Esperar repuestos",
          nota: "Repuestos que se esperan",
        },
        ...(enProceso
          ? [
              {
                estado: "control_calidad" as const,
                boton: "Pasar a control de calidad",
              },
            ]
          : []),
      ];
    case "esperando_repuestos":
      return [{ estado: "en_reparacion", boton: "Repuestos recibidos" }];
    case "control_calidad":
      return supervisa
        ? [
            {
              estado: "en_reparacion",
              boton: "Devolver a reparación",
              nota: "Qué se debe corregir",
            },
          ]
        : [];
    default:
      return [];
  }
}

/** Ventas y administración cancelan antes del trabajo; con trabajo aprobado, solo administración. */
export function puedeCancelarOrden(estado: string, rol: Rol) {
  if (rol === "admin")
    return !["terminado", "entregado", "cancelado"].includes(estado);
  return (
    rol === "vendedor" &&
    ["pendiente", "en_diagnostico", "esperando_aprobacion"].includes(estado)
  );
}

const partesLima = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** Valor para un campo datetime-local en hora de Lima («2026-12-05T15:30»). */
export function fechaLocalLima(iso: string | null | undefined) {
  if (!iso) return "";
  const fecha = new Date(iso);
  if (!Number.isFinite(fecha.getTime())) return "";
  const p = Object.fromEntries(
    partesLima.formatToParts(fecha).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Fecha de un campo datetime-local, interpretada en hora de Lima (UTC−5, sin horario de verano). */
export function desdeFechaLocalLima(valor: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(valor)) return null;
  const fecha = new Date(valor + ":00-05:00");
  return Number.isFinite(fecha.getTime()) ? fecha.toISOString() : null;
}

/** Estados de una tarea de la orden (PT-22.1). */
export const etiquetasTarea = {
  pendiente: "Pendiente",
  en_curso: "En curso",
  terminada: "Terminada",
  anulada: "Anulada",
} as const;

/** «45 min», «1 h 30 min». */
export function textoMinutos(minutos: number) {
  const m = Math.max(0, Math.round(minutos));
  if (m < 60) return `${m} min`;
  const resto = m % 60;
  return `${Math.floor(m / 60)} h${resto ? ` ${resto} min` : ""}`;
}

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

type Rol = "admin" | "vendedor" | "mecanico" | "caja";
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
            { estado: "terminado", boton: "Dar por terminada" },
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

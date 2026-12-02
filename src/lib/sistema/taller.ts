export const states = [
  "ingresado",
  "cotizado",
  "aprobado",
  "asignado",
  "en_proceso",
  "listo",
  "entregado",
  "cancelado",
] as const;
export const labels = {
  ingresado: "Ingresado",
  cotizado: "Cotizado",
  aprobado: "Aprobado",
  asignado: "Asignado",
  en_proceso: "En proceso",
  listo: "Listo",
  entregado: "Entregado",
  cancelado: "Cancelado",
} as const;
export const dateTime = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "America/Lima",
});
export const sol = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "PEN",
});

export const states = [
  "ingresado",
  "cotizado",
  "aprobado",
  "en_proceso",
  "listo",
  "entregado",
] as const;
export const labels = {
  ingresado: "Ingresado",
  cotizado: "Cotizado",
  aprobado: "Aprobado",
  en_proceso: "En proceso",
  listo: "Listo",
  entregado: "Entregado",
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

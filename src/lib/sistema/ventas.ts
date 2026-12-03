export const mediosCobro = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  billetera: "Billetera digital",
};

export const rolesVentas = ["admin", "vendedor", "caja"];
export const rolesRegistrarVenta = ["admin", "vendedor"];
export const rolesRegistrarCobro = ["admin", "caja"];
export const estadosCotizacionAprobada = [
  "aprobado",
  "en_proceso",
  "listo",
  "entregado",
];
export const numeroVenta = (numero: number) => `NV-${numero}`;

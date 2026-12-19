export const mediosCobro = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  billetera: "Billetera digital",
};

/** Medios que se ofrecen al registrar un cobro de venta (PT-10.4: Yape y Plin separados). */
export const mediosCobroVenta = {
  efectivo: "Efectivo",
  tarjeta: "Tarjeta",
  transferencia: "Transferencia",
  yape: "Yape",
  plin: "Plin",
};
export type MedioCobroVenta = keyof typeof mediosCobroVenta;
/** Yape y Plin exigen número de operación. */
export const mediosConOperacion: string[] = ["yape", "plin"];

/** Nombre de cualquier medio guardado; «billetera» queda en los cobros anteriores. */
export const nombresMedio: Record<string, string> = {
  ...mediosCobroVenta,
  billetera: "Billetera digital (anterior)",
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
/** Nota de venta interna, con el mismo formato que su PDF: NV01-000001. */
export const numeroVenta = (numero: number) =>
  `NV01-${String(numero).padStart(6, "0")}`;

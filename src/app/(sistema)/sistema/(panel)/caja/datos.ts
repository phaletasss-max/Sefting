export const rolesCaja = ["admin", "caja"];

export type Turno = {
  id: string;
  operador_id: string;
  operador: string;
  abierta: string;
  cerrada: string | null;
  apertura: number;
  efectivo_esperado: number;
  efectivo_contado: number | null;
  diferencia: number | null;
  cobros_efectivo: number;
  cobros_otros_medios: number;
  cantidad_cobros: number;
  ingresos_efectivo: number;
  retiros_efectivo: number;
  cantidad_movimientos: number;
  cobros_tarjeta: number;
  cobros_transferencia: number;
  cobros_yape: number;
  cobros_plin: number;
  cobros_billetera: number;
};

export const columnasTurno =
  "id,operador_id,operador,abierta,cerrada,apertura,efectivo_esperado,efectivo_contado,diferencia,cobros_efectivo,cobros_otros_medios,cantidad_cobros,ingresos_efectivo,retiros_efectivo,cantidad_movimientos,cobros_tarjeta,cobros_transferencia,cobros_yape,cobros_plin,cobros_billetera";

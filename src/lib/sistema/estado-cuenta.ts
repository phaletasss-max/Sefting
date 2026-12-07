/**
 * Estado de cuenta del cliente (PT-15.2). La base lo calcula (`estado_cuenta_cliente`);
 * aquí solo se valida la respuesta, se pasan los montos a céntimos y se comprueba
 * que el saldo acumulado cuadre antes de mostrarlo o imprimirlo.
 */
import { z } from "zod";

const monto = z.coerce.number().finite().min(-9999999999.99).max(9999999999.99);
const fecha = z.string().refine((v) => Number.isFinite(Date.parse(v)));

export const tiposMovimiento = {
  venta: "Venta",
  anulacion: "Anulación",
  cobro: "Cobro",
  aplicacion: "Adelanto aplicado",
  devolucion: "Devolución",
  ajuste_devolucion_parcial: "Ajuste por devolución parcial",
  reembolso_parcial: "Reembolso parcial",
  adelanto: "Adelanto recibido",
  devolucion_adelanto: "Adelanto devuelto",
  aplicacion_externa: "Adelanto usado en otra venta",
} as const;

const movimiento = z.object({
  id: z.string(),
  fecha,
  tipo: z.enum(Object.keys(tiposMovimiento) as [keyof typeof tiposMovimiento]),
  documento: z.string(),
  venta_id: z.uuid().nullable(),
  cargo: monto,
  abono: monto,
  detalle: z.string().nullable(),
  saldo: monto,
});

export const respuestaCuenta = z.object({
  cliente: z.object({
    id: z.uuid(),
    nombre: z.string(),
    documento: z.string().nullable(),
    activo: z.boolean(),
  }),
  desde: z.string().nullable(),
  hasta: z.string().nullable(),
  saldo_anterior: monto,
  movimientos: z.array(movimiento),
  totales: z.object({
    ventas: monto,
    anulaciones: monto,
    cobros: monto,
    devoluciones: monto,
    ajustes_devolucion_parcial: monto.optional().default(0),
    adelantos: monto,
    adelantos_devueltos: monto,
    cargos: monto,
    abonos: monto,
  }),
  saldo_final: monto,
  saldo_ventas: monto,
  saldo_favor: monto,
  saldo: monto,
  cuadra: z.boolean(),
});

export const centimos = (n: number) => Math.round(n * 100);

/** Pasa la respuesta a céntimos y verifica el acumulado; null si algo no cuadra. */
export function construirCuenta(dato: unknown) {
  const r = respuestaCuenta.safeParse(dato);
  if (!r.success || !r.data.cuadra) return null;
  const c = r.data;
  let acumulado = centimos(c.saldo_anterior);
  const movimientos = [];
  for (const m of c.movimientos) {
    const cargo = centimos(m.cargo),
      abono = centimos(m.abono);
    acumulado += cargo - abono;
    if (acumulado !== centimos(m.saldo)) return null;
    movimientos.push({ ...m, cargo, abono, saldo: acumulado });
  }
  if (acumulado !== centimos(c.saldo_final)) return null;
  // Sin filtro de fechas, el saldo final es el saldo actual del cliente.
  if (!c.desde && !c.hasta && acumulado !== centimos(c.saldo)) return null;
  const t = c.totales;
  return {
    cliente: c.cliente,
    desde: c.desde,
    hasta: c.hasta,
    saldoAnterior: centimos(c.saldo_anterior),
    saldoFinal: acumulado,
    saldoVentas: centimos(c.saldo_ventas),
    saldoFavor: centimos(c.saldo_favor),
    saldo: centimos(c.saldo),
    totales: {
      ventas: centimos(t.ventas),
      anulaciones: centimos(t.anulaciones),
      cobros: centimos(t.cobros),
      devoluciones: centimos(t.devoluciones),
      ajustesDevolucionParcial: centimos(t.ajustes_devolucion_parcial),
      adelantos: centimos(t.adelantos),
      adelantosDevueltos: centimos(t.adelantos_devueltos),
    },
    movimientos,
  };
}
export type EstadoCuenta = NonNullable<ReturnType<typeof construirCuenta>>;
export type MovimientoCuenta = EstadoCuenta["movimientos"][number];

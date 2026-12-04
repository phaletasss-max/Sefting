import { importeCentimos } from "./caja-control.ts";
export type Cuenta = { id: string; nombre: string; inicial: number };
export const tiposBanco = [
  "deposito",
  "transferencia",
  "cobro_transferencia",
  "cobro_yape",
  "cobro_plin",
  "pago_proveedor",
] as const;
export type TipoBanco = (typeof tiposBanco)[number];
export type MovimientoBanco = {
  id: number;
  tipo: TipoBanco;
  origen: string;
  destino: string;
  importe: number;
  fecha: string;
  referencia: string;
  conciliadas: string[];
};
export type LibroBanco = {
  cajaInicial: number;
  cuentas: Cuenta[];
  movimientos: MovimientoBanco[];
};
export const libroInicial = (): LibroBanco => ({
  cajaInicial: 100000,
  cuentas: [
    { id: "A", nombre: "Cuenta ficticia A", inicial: 250000 },
    { id: "B", nombre: "Cuenta ficticia B", inicial: 50000 },
  ],
  movimientos: [],
});
export function saldosBanco(l: LibroBanco, antesDe?: string) {
  const saldos: Record<string, number> = Object.fromEntries(
    l.cuentas.map((c) => [c.id, c.inicial]),
  );
  saldos.caja = l.cajaInicial;
  for (const m of l.movimientos) {
    if (antesDe && m.fecha >= antesDe) continue;
    if (m.origen in saldos) saldos[m.origen] -= m.importe;
    if (m.destino in saldos) saldos[m.destino] += m.importe;
  }
  return saldos;
}
function fechaValida(s: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + "T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function registrarBanco(
  l: LibroBanco,
  d: {
    tipo: TipoBanco;
    origen: string;
    destino: string;
    importe: string;
    fecha: string;
    referencia: string;
  },
): { ok: true; libro: LibroBanco } | { ok: false; error: string } {
  const fail = (error: string) => ({ ok: false as const, error });
  const importe = importeCentimos(d.importe),
    ref = d.referencia.trim();
  if (
    !tiposBanco.includes(d.tipo) ||
    importe === null ||
    !fechaValida(d.fecha) ||
    ref.length < 3 ||
    ref.length > 80
  )
    return fail("Revisa importe, fecha y referencia (3 a 80 caracteres).");
  if (l.movimientos.length >= 200)
    return fail("Máximo 200 movimientos de prueba.");
  if (
    l.movimientos.some((m) => m.referencia.toLowerCase() === ref.toLowerCase())
  )
    return fail("Referencia de prueba ya utilizada.");
  const esCuenta = (s: string) => l.cuentas.some((c) => c.id === s);
  let origen = d.origen,
    destino = d.destino;
  switch (d.tipo) {
    case "deposito":
      origen = "caja";
      if (!esCuenta(destino)) return fail("Selecciona la cuenta de destino.");
      break;
    case "transferencia":
      if (!esCuenta(origen) || !esCuenta(destino) || origen === destino)
        return fail("Selecciona dos cuentas diferentes.");
      break;
    case "pago_proveedor":
      destino = "externo";
      if (!esCuenta(origen)) return fail("Selecciona la cuenta de origen.");
      break;
    default:
      origen = "externo";
      if (!esCuenta(destino)) return fail("Selecciona la cuenta receptora.");
  }
  // La demostración no permite insertar movimientos retroactivos respecto del último registro.
  if (l.movimientos.some((m) => m.fecha > d.fecha))
    return fail("Registra movimientos de prueba en orden de fecha.");
  const saldos = saldosBanco(l);
  if (origen in saldos && saldos[origen] < importe)
    return fail("Saldo ficticio insuficiente.");
  if (destino in saldos && !Number.isSafeInteger(saldos[destino] + importe))
    return fail("Saldo fuera de rango.");
  return {
    ok: true,
    libro: {
      ...l,
      movimientos: [
        ...l.movimientos,
        {
          id: l.movimientos.length + 1,
          tipo: d.tipo,
          origen,
          destino,
          importe,
          fecha: d.fecha,
          referencia: ref,
          conciliadas: [],
        },
      ],
    },
  };
}
export function conciliarBanco(
  l: LibroBanco,
  id: number,
  cuenta: string,
  valor: boolean,
) {
  if (!l.cuentas.some((c) => c.id === cuenta)) return l;
  return {
    ...l,
    movimientos: l.movimientos.map((m) =>
      m.id === id && (m.origen === cuenta || m.destino === cuenta)
        ? {
            ...m,
            conciliadas: valor
              ? [...new Set([...m.conciliadas, cuenta])]
              : m.conciliadas.filter((c) => c !== cuenta),
          }
        : m,
    ),
  };
}
export function resumenBanco(l: LibroBanco, cuenta: string, mes: string) {
  if (
    !l.cuentas.some((c) => c.id === cuenta) ||
    !/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)
  )
    return null;
  const inicio = mes + "-01",
    fin = new Date(inicio + "T00:00:00Z");
  fin.setUTCMonth(fin.getUTCMonth() + 1);
  const limite = fin.toISOString().slice(0, 10),
    apertura = saldosBanco(l, inicio)[cuenta],
    cierre = saldosBanco(l, limite)[cuenta];
  const movimientos = l.movimientos.filter(
    (m) =>
      m.fecha >= inicio &&
      m.fecha < limite &&
      (m.origen === cuenta || m.destino === cuenta),
  );
  const pendientes = movimientos.filter((m) => !m.conciliadas.includes(cuenta));
  return {
    apertura,
    cierre,
    movimientos,
    pendientes: pendientes.length,
    netoPendiente: pendientes.reduce(
      (s, m) => s + (m.destino === cuenta ? m.importe : -m.importe),
      0,
    ),
  };
}

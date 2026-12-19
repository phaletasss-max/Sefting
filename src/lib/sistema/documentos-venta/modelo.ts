export type TipoVenta = "nota" | "boleta" | "factura";
export type Afectacion = "10" | "20" | "30";
export const mediosPago = {
  efectivo: "Efectivo",
  yape: "Yape",
  plin: "Plin",
  transferencia: "Transferencia",
  tarjeta: "Tarjeta",
} as const;
export type MedioPago = keyof typeof mediosPago;
export function esMedioPago(value: unknown): value is MedioPago {
  return typeof value === "string" && Object.hasOwn(mediosPago, value);
}
export type Partida = {
  descripcion: string;
  cantidad: number;
  unidad: "NIU" | "ZZ" | null;
  codigoSunat?: string;
  afectacion: Afectacion;
  subtotal: number;
  descuento: number;
  igv: number;
};
export type Cuota = { fecha: string; importe: number };
export type Venta = {
  referencia: string;
  fecha: Date | null;
  numeracion: string | null;
  estado: "borrador" | "descartado" | "muestra" | "interno";
  emisor: {
    nombre: string;
    ruc: string;
    direccion: string;
    anexo: string | null;
    telefono?: string;
    correo?: string;
  };
  cliente: {
    nombre: string;
    documento?: string;
    tipo?: "1" | "6";
    direccion?: string;
    telefono?: string;
    placa?: string;
  };
  lineas: Partida[];
  pago: {
    forma: "contado" | "credito";
    medio?: MedioPago;
    saldo: number;
    adelanto: number | null;
    cuotas: Cuota[];
  };
  totales: { subtotal: number; igv: number; total: number };
  atendidoPor?: string;
  observaciones?: string;
  detraccion?: {
    codigo: string;
    porcentaje: number;
    importe: number;
    cuenta?: string;
  };
  retencion?: { porcentaje: number; importe: number };
};

export function centimos(monto: string | number) {
  const value = String(monto);
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) throw new Error("Importe inválido");
  const [entero, decimals = ""] = value.split(".");
  const result = Number(entero) * 100 + Number(decimals.padEnd(2, "0"));
  if (!Number.isSafeInteger(result) || result > 999_999_999_999)
    throw new Error("Importe fuera de rango");
  return result;
}
export const monto = (cents: number) => (cents / 100).toFixed(2);
export const soles = (cents: number) => "S/ " + monto(cents);
const numeros = [
  "cero",
  "uno",
  "dos",
  "tres",
  "cuatro",
  "cinco",
  "seis",
  "siete",
  "ocho",
  "nueve",
  "diez",
  "once",
  "doce",
  "trece",
  "catorce",
  "quince",
  "dieciséis",
  "diecisiete",
  "dieciocho",
  "diecinueve",
  "veinte",
  "veintiuno",
  "veintidós",
  "veintitrés",
  "veinticuatro",
  "veinticinco",
  "veintiséis",
  "veintisiete",
  "veintiocho",
  "veintinueve",
];
const decenas = [
  "",
  "",
  "veinte",
  "treinta",
  "cuarenta",
  "cincuenta",
  "sesenta",
  "setenta",
  "ochenta",
  "noventa",
];
const centenas = [
  "",
  "ciento",
  "doscientos",
  "trescientos",
  "cuatrocientos",
  "quinientos",
  "seiscientos",
  "setecientos",
  "ochocientos",
  "novecientos",
];

function letras(n: number): string {
  if (n < 30) return numeros[n];
  if (n < 100)
    return decenas[Math.floor(n / 10)] + (n % 10 ? " y " + letras(n % 10) : "");
  if (n === 100) return "cien";
  if (n < 1000)
    return (
      centenas[Math.floor(n / 100)] + (n % 100 ? " " + letras(n % 100) : "")
    );
  const unidad = n >= 1_000_000 ? 1_000_000 : 1000;
  const grupos = Math.floor(n / unidad);
  const nombre =
    unidad === 1000
      ? grupos === 1
        ? "mil"
        : apocope(letras(grupos)) + " mil"
      : grupos === 1
        ? "un millón"
        : apocope(letras(grupos)) + " millones";
  return nombre + (n % unidad ? " " + letras(n % unidad) : "");
}
function apocope(texto: string) {
  return texto.replace(/veintiuno$/, "veintiún").replace(/uno$/, "un");
}

export function importeEnLetras(cents: number) {
  const enteros = Math.floor(cents / 100);
  const fraccion = String(cents % 100).padStart(2, "0");
  return (
    apocope(letras(enteros)) +
    " con " +
    fraccion +
    "/100 " +
    (enteros === 1 ? "sol" : "soles")
  ).toLocaleUpperCase("es-PE");
}

export function resumen(venta: Venta) {
  return venta.lineas.reduce(
    (sum, item) => {
      sum[item.afectacion] += item.subtotal;
      sum.subtotal += item.subtotal;
      sum.igv += item.igv;
      sum.descuento += item.descuento;
      return sum;
    },
    { "10": 0, "20": 0, "30": 0, subtotal: 0, igv: 0, descuento: 0 },
  );
}

export function fechaLocal(date: Date) {
  const parts = new Intl.DateTimeFormat("sv-SE", {
    timeZone: "America/Lima",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(date);
  const [dia, hora] = parts.split(" ");
  return { dia, hora };
}

/** RUC de 11 dígitos con su dígito verificador correcto (módulo 11). */
export function esRuc(doc: string) {
  if (!/^\d{11}$/.test(doc)) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const verificador =
    (11 -
      (pesos.reduce((sum, peso, i) => sum + peso * Number(doc[i]), 0) % 11)) %
    10;
  return verificador === Number(doc[10]);
}

export function revisarVenta(tipo: TipoVenta, venta: Venta) {
  const faltantes: string[] = [];
  const c = venta.cliente;
  const tot = resumen(venta);
  const fechaValida = venta.fecha && Number.isFinite(venta.fecha.getTime());
  if (!fechaValida) faltantes.push("Fecha del documento");
  if (
    !venta.emisor.nombre.trim() ||
    !venta.emisor.direccion.trim() ||
    !esRuc(venta.emisor.ruc)
  )
    faltantes.push("Identificación y dirección del emisor");
  const patron =
    tipo === "nota"
      ? /^NV01-\d{6,8}$/
      : tipo === "factura"
        ? /^F[A-Z0-9]{3}-\d{1,8}$/
        : /^B[A-Z0-9]{3}-\d{1,8}$/;
  if (
    !venta.numeracion ||
    !patron.test(venta.numeracion) ||
    Number(venta.numeracion.split("-")[1]) < 1
  )
    faltantes.push("Serie y correlativo");
  const dinero = (v: number) =>
    Number.isSafeInteger(v) && v >= 0 && v <= 999_999_999_999;
  if (
    !Object.values(venta.totales).every(dinero) ||
    venta.totales.total <= 0 ||
    tot.subtotal !== venta.totales.subtotal ||
    tot.igv !== venta.totales.igv ||
    tot.subtotal + tot.igv !== venta.totales.total
  )
    faltantes.push("Totales conciliados");
  if (
    !venta.lineas.length ||
    venta.lineas.some(
      (i) =>
        !i.descripcion.trim() ||
        !Number.isFinite(i.cantidad) ||
        i.cantidad <= 0 ||
        ![i.subtotal, i.igv, i.descuento].every(dinero) ||
        i.igv !==
          (i.afectacion === "10"
            ? Math.floor((i.subtotal * 18 + 50) / 100)
            : 0),
    )
  )
    faltantes.push("Partidas e IGV conciliados");
  if (
    c.documento &&
    !(c.tipo === "6"
      ? esRuc(c.documento)
      : c.tipo === "1" && /^\d{8}$/.test(c.documento))
  )
    faltantes.push("Documento de identidad válido");
  if (
    tipo === "factura" &&
    (c.tipo !== "6" || !c.documento || !c.nombre.trim() || !c.direccion?.trim())
  )
    faltantes.push("RUC, razón social y dirección del receptor");
  if (
    tipo === "boleta" &&
    requiereDocumentoBoleta(venta.totales.total, c.documento)
  )
    faltantes.push("Identificación del receptor para boleta superior a S/ 700");
  if (tipo !== "nota") {
    if (!venta.emisor.anexo || !/^\d{4}$/.test(venta.emisor.anexo))
      faltantes.push("Código de establecimiento");
    if (
      venta.lineas.some(
        (i) => !i.unidad || (i.codigoSunat && !/^\d{8}$/.test(i.codigoSunat)),
      )
    )
      faltantes.push("Unidades y códigos de catálogo");
    if (venta.detraccion || venta.retencion)
      faltantes.push("Homologación de detracción o retención con el proveedor");
  }
  const pago = venta.pago;
  if (
    !dinero(pago.saldo) ||
    pago.saldo > venta.totales.total ||
    (pago.adelanto !== null &&
      (!dinero(pago.adelanto) ||
        pago.adelanto + pago.saldo > venta.totales.total))
  )
    faltantes.push("Saldo y adelantos conciliados");
  if (
    pago.forma === "credito" &&
    tipo !== "nota" &&
    (tipo === "boleta" ||
      !pago.saldo ||
      !pago.cuotas.length ||
      pago.cuotas.reduce((sum, q) => sum + q.importe, 0) !== pago.saldo ||
      pago.cuotas.some(
        (q) =>
          !dinero(q.importe) ||
          !q.importe ||
          !/^\d{4}-\d{2}-\d{2}$/.test(q.fecha) ||
          !Number.isFinite(Date.parse(q.fecha)) ||
          new Date(q.fecha).toISOString().slice(0, 10) !== q.fecha ||
          (fechaValida && q.fecha < fechaLocal(venta.fecha!).dia),
      ))
  )
    faltantes.push("Cuotas de crédito conciliadas y modalidad soportada");
  if (
    pago.forma === "contado" &&
    ((tipo !== "nota" && pago.saldo) || pago.cuotas.length)
  )
    faltantes.push("Contado sin saldo previsto ni cuotas");
  return faltantes;
}

export function requiereDocumentoBoleta(
  total: number,
  documento?: string | null,
) {
  return total > 70_000 && !documento?.trim();
}

export function formaPagoImpresion(tipo: TipoVenta, pago: Venta["pago"]) {
  if (tipo !== "nota" || pago.forma === "credito")
    return pago.forma === "credito" ? "Crédito" : "Contado";
  if (!pago.saldo) return "Contado";
  return pago.forma === "contado" && (pago.adelanto ?? 0) > 0
    ? "Contado con adelanto"
    : "Pendiente de pago";
}

export function importesImpresion(item: Partida) {
  const base = item.subtotal + item.descuento;
  const bruto =
    base + (item.afectacion === "10" ? Math.floor((base * 18 + 50) / 100) : 0);
  const importe = item.subtotal + item.igv;
  // El descuento incluye el residuo del redondeo del impuesto de la partida.
  // Mantiene el importe contable guardado, incluso al cruzar un límite de redondeo.
  return { base, bruto, descuento: bruto - importe, importe };
}

export function codigoProductoImpresion(item: Partida, respaldo?: string) {
  if (item.codigoSunat && /^\d{8}$/.test(item.codigoSunat)) {
    return { codigo: item.codigoSunat, pendiente: false };
  }
  return {
    codigo: respaldo && /^\d{8}$/.test(respaldo) ? respaldo : null,
    pendiente: true,
  };
}

/**
 * Formatos comunes de los documentos impresos: fecha, hora, montos, cantidades,
 * kilometraje, unidades y números de documento iguales en cotizaciones, actas,
 * órdenes de trabajo, compras, estados de cuenta y recibos (diagnóstico de PDF,
 * hallazgos 20 y 21).
 *
 * - Fechas y horas siempre en hora de Lima, `dd/mm/aaaa` y `HH:mm` (24 h).
 * - Números con el formato de es-PE: `1,234.50`.
 * - Nada de UUID en papel: si un registro no tiene número propio, se imprime
 *   una referencia corta de 8 caracteres.
 *
 * Son funciones puras (sin pdf-lib) para poder probarlas y usarlas también en
 * pantallas y exportaciones.
 */

const ZONA = "America/Lima";
export const SIN_DATO = "—";

const fechaLima = new Intl.DateTimeFormat("es-PE", {
  timeZone: ZONA,
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});
const horaLima = new Intl.DateTimeFormat("es-PE", {
  timeZone: ZONA,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const fechaLargaLima = new Intl.DateTimeFormat("es-PE", {
  timeZone: ZONA,
  day: "numeric",
  month: "long",
  year: "numeric",
});
const dosDecimales = new Intl.NumberFormat("es-PE", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const hastaTresDecimales = new Intl.NumberFormat("es-PE", {
  maximumFractionDigits: 3,
});
const entero = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });

type Fecha = string | Date | null | undefined;
type Numero = number | string | null | undefined;

const SOLO_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Convierte a Date; una fecha sin hora (`2026-12-08`) se toma como día de Lima. */
function aFecha(valor: Fecha): Date | null {
  if (valor === null || valor === undefined || valor === "") return null;
  if (valor instanceof Date)
    return Number.isNaN(valor.getTime()) ? null : valor;
  const texto = valor.trim();
  // Mediodía de Lima: el día no cambia al formatear en America/Lima.
  const iso = SOLO_FECHA.test(texto) ? texto + "T12:00:00-05:00" : texto;
  const fecha = new Date(iso);
  return Number.isNaN(fecha.getTime()) ? null : fecha;
}

function aNumero(valor: Numero): number | null {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = typeof valor === "number" ? valor : Number(valor);
  return Number.isFinite(n) ? n : null;
}

/** `08/12/2026`, o «—» si no hay fecha válida. */
export function fechaPdf(valor: Fecha, vacio = SIN_DATO): string {
  const fecha = aFecha(valor);
  return fecha ? fechaLima.format(fecha) : vacio;
}

/** `14:05` en hora de Lima. Una fecha sin hora no tiene hora: devuelve «—». */
export function horaPdf(valor: Fecha, vacio = SIN_DATO): string {
  if (typeof valor === "string" && SOLO_FECHA.test(valor.trim())) return vacio;
  const fecha = aFecha(valor);
  return fecha ? horaLima.format(fecha) : vacio;
}

/** `08/12/2026 14:05`; una fecha sin hora se imprime solo como fecha. */
export function fechaHoraPdf(valor: Fecha, vacio = SIN_DATO): string {
  const fecha = aFecha(valor);
  if (!fecha) return vacio;
  if (typeof valor === "string" && SOLO_FECHA.test(valor.trim()))
    return fechaLima.format(fecha);
  return fechaLima.format(fecha) + " " + horaLima.format(fecha);
}

/** `8 de diciembre de 2026`, para textos legales de actas y constancias. */
export function fechaLargaPdf(valor: Fecha, vacio = SIN_DATO): string {
  const fecha = aFecha(valor);
  return fecha ? fechaLargaLima.format(fecha) : vacio;
}

/** `1,234.50` (sin símbolo), para columnas de importes. */
export function montoPdf(valor: Numero, vacio = SIN_DATO): string {
  const n = aNumero(valor);
  return n === null ? vacio : dosDecimales.format(n);
}

/** `S/ 1,234.50`; los negativos, `-S/ 12.00`. */
export function solesPdf(valor: Numero, vacio = SIN_DATO): string {
  return importePdf(valor, "PEN", vacio);
}

/** Importe con su moneda: `S/ 1,234.50` o `US$ 1,234.50`. */
export function importePdf(
  valor: Numero,
  moneda: "PEN" | "USD" = "PEN",
  vacio = SIN_DATO,
): string {
  const n = aNumero(valor);
  if (n === null) return vacio;
  const simbolo = moneda === "USD" ? "US$ " : "S/ ";
  const absoluto = dosDecimales.format(Math.abs(n));
  return (n < 0 && absoluto !== "0.00" ? "-" : "") + simbolo + absoluto;
}

/** Cantidad con hasta 3 decimales y sin ceros sobrantes: `2`, `1.5`, `0.125`. */
export function cantidadPdf(valor: Numero, vacio = SIN_DATO): string {
  const n = aNumero(valor);
  return n === null ? vacio : hastaTresDecimales.format(n);
}

/** Kilometraje: `12,345 km`. */
export function kmPdf(valor: Numero, vacio = SIN_DATO): string {
  const n = aNumero(valor);
  return n === null ? vacio : entero.format(Math.round(n)) + " km";
}

/**
 * Unidad legible para el papel (catálogo 03 de SUNAT). `ZZ` y `NIU` son
 * códigos internos: el cliente lee `SERV` y `UND`.
 */
const UNIDADES: Record<string, string> = {
  NIU: "UND",
  ZZ: "SERV",
  GLL: "GAL",
  LTR: "L",
  MLT: "ML",
  KGM: "KG",
  GRM: "G",
  MTR: "M",
  CMT: "CM",
  MTK: "M2",
  MTQ: "M3",
  BX: "CAJA",
  PK: "PAQ",
  SET: "JGO",
  KT: "KIT",
  PR: "PAR",
  DZN: "DOC",
};
export function unidadPdf(codigo: string | null | undefined): string {
  const c = (codigo ?? "").trim().toUpperCase();
  if (!c) return "";
  return UNIDADES[c] ?? c;
}

/** Número de documento con prefijo y ceros: `COT-000012`, `OC-000001`. */
export function numeroDocumentoPdf(
  prefijo: string,
  numero: Numero,
  ancho = 6,
  vacio = "Sin número",
): string {
  const n = aNumero(numero);
  if (n === null || n < 0 || !Number.isInteger(n)) return vacio;
  return prefijo + "-" + String(n).padStart(ancho, "0");
}

/** Serie y correlativo: `NV01-000001`, `F001-00000123`. */
export function numeroSeriePdf(
  serie: string | null | undefined,
  numero: Numero,
  ancho = 6,
  vacio = "Sin número",
): string {
  const s = (serie ?? "").trim().toUpperCase();
  const n = aNumero(numero);
  if (!s || n === null || n < 0 || !Number.isInteger(n)) return vacio;
  return s + "-" + String(n).padStart(ancho, "0");
}

/**
 * Referencia corta para un registro sin número propio: los primeros 8
 * caracteres del UUID en mayúsculas (`Ref. 3F2A9C1B`). Nunca el UUID entero.
 */
export function referenciaPdf(
  id: string | null | undefined,
  vacio = SIN_DATO,
): string {
  const limpio = (id ?? "").replace(/[^0-9a-fA-F]/g, "");
  return limpio.length >= 8
    ? "Ref. " + limpio.slice(0, 8).toUpperCase()
    : vacio;
}

/** Texto recortado, o «—» si está vacío. */
export function textoPdf(
  valor: string | null | undefined,
  vacio = SIN_DATO,
): string {
  const t = (valor ?? "").trim();
  return t || vacio;
}

/**
 * Parte un texto escrito en pantalla en sus renglones (condiciones, garantía,
 * cuentas bancarias): respeta los saltos de línea, quita espacios sobrantes y
 * deja como máximo un renglón vacío seguido. Cada PDF parte después cada
 * renglón al ancho de su columna.
 */
export function renglonesPdf(valor: string | null | undefined): string[] {
  const renglones = (valor ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((r) => r.replace(/[ \t]+/g, " ").trim());
  const salida: string[] = [];
  for (const r of renglones) {
    if (!r && (!salida.length || salida[salida.length - 1] === "")) continue;
    salida.push(r);
  }
  while (salida.length && salida[salida.length - 1] === "") salida.pop();
  return salida;
}

import { rgb, type PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
import type { Firmante } from "./evidencias.ts";

/** Firma en pantalla lista para imprimir. */
export type FirmaPdf = { png: Uint8Array; nombre: string; registrada: string };
/** Evidencia digital de un acta: firmas en pantalla (PT-16.3) y fotos (PT-16.4). */
export type EvidenciaPdf = {
  firmas: Partial<Record<Firmante, FirmaPdf>>;
};
export const evidenciaVacia: EvidenciaPdf = { firmas: {} };

const gris = rgb(0.4, 0.4, 0.4);
const fecha = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  dateStyle: "short",
  timeStyle: "short",
});

/** Texto de constancia bajo una firma digital. */
export const constanciaFirma = (f: FirmaPdf) =>
  `Firmado en pantalla el ${fecha.format(new Date(f.registrada))}`;

/** Incrusta las firmas del acta una sola vez; si un PNG está dañado, esa firma se omite. */
export async function incrustarFirmas(doc: PDFDocument, ev: EvidenciaPdf) {
  const r: Partial<
    Record<
      Firmante,
      { imagen: Awaited<ReturnType<PDFDocument["embedPng"]>> } & FirmaPdf
    >
  > = {};
  for (const [firmante, f] of Object.entries(ev.firmas) as [
    Firmante,
    FirmaPdf,
  ][]) {
    const imagen = await doc.embedPng(f.png).catch(() => null);
    if (imagen) r[firmante] = { ...f, imagen };
  }
  return r;
}

/**
 * Dibuja una firma centrada sobre la línea de firma: base en «linea», dentro de «ancho» y con
 * altura máxima «alto». Debajo de la línea queda la constancia de firma en pantalla.
 */
export function dibujarFirma(
  pagina: PDFPage,
  fuente: PDFFont,
  firma: { imagen: Awaited<ReturnType<PDFDocument["embedPng"]>> } & FirmaPdf,
  x: number,
  linea: number,
  ancho: number,
  alto: number,
  constancia?: { y: number; tamano?: number },
) {
  const escala = Math.min(
    ancho / firma.imagen.width,
    alto / firma.imagen.height,
  );
  const w = firma.imagen.width * escala,
    h = firma.imagen.height * escala;
  pagina.drawImage(firma.imagen, {
    x: x + (ancho - w) / 2,
    y: linea + 1,
    width: w,
    height: h,
  });
  if (constancia) {
    const texto = constanciaFirma(firma);
    const t = constancia.tamano ?? 6.5;
    pagina.drawText(texto, {
      x: x + (ancho - fuente.widthOfTextAtSize(texto, t)) / 2,
      y: constancia.y,
      size: t,
      font: fuente,
      color: gris,
    });
  }
}

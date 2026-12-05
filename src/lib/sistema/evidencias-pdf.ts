import { rgb, type PDFDocument, type PDFFont, type PDFPage } from "pdf-lib";
import {
  etiquetaVista,
  vistasEvidencia,
  type Firmante,
  type VistaEvidencia,
} from "./evidencias.ts";

/** Firma en pantalla lista para imprimir. */
export type FirmaPdf = { png: Uint8Array; nombre: string; registrada: string };
/** Evidencia digital de un acta: firmas en pantalla (PT-16.3) y fotos (PT-16.4). */
export type EvidenciaPdf = {
  firmas: Partial<Record<Firmante, FirmaPdf>>;
  /** JPG reducidos (fotoParaPdf), en el orden en que se registraron. */
  fotos?: FotoPdf[];
};
export type FotoPdf = {
  momento: "ingreso" | "salida";
  tipo: VistaEvidencia;
  nota?: string | null;
  jpg: Uint8Array;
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

const tinta = rgb(0.12, 0.13, 0.15),
  vino = rgb(0.49, 0.07, 0.16),
  borde = rgb(0.83, 0.84, 0.85),
  fondo = rgb(0.96, 0.96, 0.96);

/** Texto que la fuente estándar puede dibujar; lo demás se reemplaza por «?». */
function limpio(valor: string, fuente: PDFFont) {
  return [...valor.replace(/\s+/g, " ")]
    .map((c) => {
      try {
        fuente.encodeText(c);
        return c;
      } catch {
        return "?";
      }
    })
    .join("");
}

/**
 * Agrega al final del acta un anexo fotográfico (A4). En el acta de ingreso, las fotos del
 * ingreso en cuadrícula; en la de salida, cada vista con la foto del ingreso y la de salida
 * lado a lado. Devuelve cuántas fotos se imprimieron (las dañadas se omiten).
 */
export async function anexoFotografico(
  doc: PDFDocument,
  normal: PDFFont,
  negrita: PDFFont,
  fotos: readonly FotoPdf[],
  tipo: "ingreso" | "salida",
  placa: string,
) {
  const lista = fotos.filter(
    (f) => tipo === "salida" || f.momento === "ingreso",
  );
  if (!lista.length) return 0;
  const imagenes = await Promise.all(
    lista.map(async (f) => ({
      ...f,
      imagen: await doc.embedJpg(f.jpg).catch(() => null),
    })),
  );
  const validas = imagenes.filter((f) => f.imagen);
  if (!validas.length) return 0;
  const A4 = { ancho: 595.28, alto: 841.89 },
    m = 40,
    util = A4.ancho - 2 * m;
  let pagina = doc.addPage([A4.ancho, A4.alto]);
  let y = A4.alto - m;
  const encabezado = () => {
    pagina.drawText(limpio(`ANEXO FOTOGRÁFICO · ${placa}`, negrita), {
      x: m,
      y: y - 12,
      size: 12,
      font: negrita,
      color: vino,
    });
    pagina.drawText(
      limpio(
        tipo === "salida"
          ? "Fotos del ingreso y de la salida, por vista"
          : "Fotos del vehículo al ingreso",
        normal,
      ),
      { x: m, y: y - 26, size: 8.5, font: normal, color: gris },
    );
    y -= 38;
  };
  const nuevaPagina = () => {
    pagina = doc.addPage([A4.ancho, A4.alto]);
    y = A4.alto - m;
    encabezado();
  };
  const celda = (
    f: (typeof validas)[number] | undefined,
    x: number,
    ancho: number,
    alto: number,
    rotulo: string,
  ) => {
    pagina.drawRectangle({
      x,
      y: y - alto,
      width: ancho,
      height: alto,
      color: fondo,
      borderColor: borde,
      borderWidth: 0.6,
    });
    if (f?.imagen) {
      const esc = Math.min(ancho / f.imagen.width, alto / f.imagen.height);
      const w = f.imagen.width * esc,
        h = f.imagen.height * esc;
      pagina.drawImage(f.imagen, {
        x: x + (ancho - w) / 2,
        y: y - alto + (alto - h) / 2,
        width: w,
        height: h,
      });
    } else
      pagina.drawText("Sin foto", {
        x: x + ancho / 2 - normal.widthOfTextAtSize("Sin foto", 8) / 2,
        y: y - alto / 2,
        size: 8,
        font: normal,
        color: gris,
      });
    let texto = limpio(rotulo, normal);
    while (texto.length > 3 && normal.widthOfTextAtSize(texto, 7.5) > ancho)
      texto = texto.slice(0, -2) + "…";
    pagina.drawText(limpio(texto, normal), {
      x,
      y: y - alto - 10,
      size: 7.5,
      font: normal,
      color: tinta,
    });
  };
  const rotulo = (f: (typeof validas)[number]) =>
    etiquetaVista[f.tipo] + (f.nota ? " · " + f.nota : "");
  encabezado();
  if (tipo === "ingreso") {
    const col = 3,
      sep = 10,
      ancho = (util - sep * (col - 1)) / col,
      alto = ancho * 0.75;
    for (let i = 0; i < validas.length; i += col) {
      if (y - alto - 16 < m + 20) nuevaPagina();
      validas
        .slice(i, i + col)
        .forEach((f, j) =>
          celda(f, m + j * (ancho + sep), ancho, alto, rotulo(f)),
        );
      y -= alto + 20;
    }
  } else {
    const sep = 12,
      ancho = (util - sep) / 2,
      alto = Math.min(ancho * 0.75, 150);
    const filas: [
      (typeof validas)[number] | undefined,
      (typeof validas)[number] | undefined,
      string,
    ][] = [];
    for (const [vista] of vistasEvidencia) {
      const ingreso = validas.filter(
        (f) => f.tipo === vista && f.momento === "ingreso",
      );
      const salida = validas.filter(
        (f) => f.tipo === vista && f.momento === "salida",
      );
      for (let k = 0; k < Math.max(ingreso.length, salida.length); k++)
        filas.push([ingreso[k], salida[k], etiquetaVista[vista]]);
    }
    for (const [ingreso, salida, nombre] of filas) {
      if (y - alto - 16 < m + 20) nuevaPagina();
      celda(
        ingreso,
        m,
        ancho,
        alto,
        nombre + " · ingreso" + (ingreso?.nota ? " · " + ingreso.nota : ""),
      );
      celda(
        salida,
        m + ancho + sep,
        ancho,
        alto,
        nombre + " · salida" + (salida?.nota ? " · " + salida.nota : ""),
      );
      y -= alto + 20;
    }
  }
  return validas.length;
}

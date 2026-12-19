import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { unidadPdf } from "./formatos-pdf.ts";
import { marcaAguaEmpresa } from "./marca-agua-pdf.ts";
export type EmpresaCotizacion = {
  nombre: string;
  ruc: string;
  direccion: string;
  telefono: string;
};
export type DocumentoCotizacion = {
  empresa: EmpresaCotizacion;
  referencia: string;
  fecha: string;
  cliente: string;
  documento?: string | null;
  telefono?: string | null;
  vehiculo?: string;
  vigencia?: string;
  condiciones?: string;
  garantia?: string;
  estado?: string;
  cuentas?: string;
  aceptacion?: string;
  firmaAceptacion?: boolean;
  precioConIgv?: boolean;
  lineas: {
    descripcion: string;
    cantidad: string;
    unidad: string;
    precio: number;
    descuento: number;
    total: number;
    afectacion?: string;
  }[];
  subtotal: number;
  igv: number;
  total: number;
  descuento?: number;
};
const tinta = rgb(0.12, 0.16, 0.21),
  vino = rgb(0.49, 0.07, 0.16),
  gris = rgb(0.36, 0.38, 0.41),
  fondo = rgb(0.95, 0.96, 0.97);
const moneda = (n: number) => "S/ " + n.toFixed(2);
function limpio(s: string, f: PDFFont) {
  return [...s.replace(/[—–]/g, "-").replace(/\s+/g, " ")]
    .map((c) => {
      try {
        f.encodeText(c);
        return c;
      } catch {
        return "?";
      }
    })
    .join("");
}
function partir(s: string, f: PDFFont, t: number, w: number) {
  const filas: string[] = [];
  let actual = "";
  for (const palabra of limpio(s, f).split(" ")) {
    if (actual && f.widthOfTextAtSize(actual + " " + palabra, t) > w) {
      filas.push(actual);
      actual = "";
    }
    if (f.widthOfTextAtSize(palabra, t) > w) {
      for (const c of palabra) {
        if (actual && f.widthOfTextAtSize(actual + c, t) > w) {
          filas.push(actual);
          actual = "";
        }
        actual += c;
      }
    } else actual = actual ? actual + " " + palabra : palabra;
  }
  if (actual) filas.push(actual);
  return filas;
}
export async function renderCotizacion(
  d: DocumentoCotizacion,
  logo: Uint8Array | null,
) {
  const doc = await PDFDocument.create();
  doc.setTitle("Cotización de servicio");
  const normal = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const imagen = logo ? await doc.embedPng(logo) : null;
  const w = 595.28,
    h = 841.89,
    m = 38,
    util = w - 2 * m;
  let p = doc.addPage([w, h]),
    y = h - m;
  const texto = (
    s: string,
    x: number,
    yy: number,
    t = 9,
    f = normal,
    c = tinta,
  ) => p.drawText(limpio(s, f), { x, y: yy, size: t, font: f, color: c });
  const derecha = (s: string, x: number, yy: number, t = 9, f = normal) =>
    texto(s, x - f.widthOfTextAtSize(limpio(s, f), t), yy, t, f);
  function parrafo(s: string, t = 9, f = normal) {
    for (const l of partir(s, f, t, util)) {
      reservar(t + 3);
      texto(l, m, y - t, t, f);
      y -= t + 3;
    }
  }
  function cabecera() {
    let x = m;
    if (imagen) {
      marcaAguaEmpresa(p, imagen);
      const esc = Math.min(95 / imagen.width, 48 / imagen.height);
      p.drawImage(imagen, {
        x: m,
        y: y - imagen.height * esc,
        width: imagen.width * esc,
        height: imagen.height * esc,
      });
      x += 95 + 12;
    }
    let yy = y - 12;
    for (const l of partir(d.empresa.nombre, bold, 12, w - m - x)) {
      texto(l, x, yy, 12, bold, vino);
      yy -= 15;
    }
    texto("RUC: " + d.empresa.ruc, x, yy, 10, bold);
    yy -= 13;
    for (const l of partir(
      [d.empresa.direccion, d.empresa.telefono].filter(Boolean).join(" | "),
      normal,
      8,
      w - m - x,
    )) {
      texto(l, x, yy, 8, normal, gris);
      yy -= 10;
    }
    y = Math.min(y - 54, yy - 8);
    texto("COTIZACIÓN DE SERVICIO", m, y - 14, 15, bold, vino);
    y -= 24;
    texto("Referencia: " + d.referencia, m, y - 9, 8, normal, gris);
    y -= 17;
  }
  function reservar(alto: number) {
    if (y - alto >= m + 18) return;
    p = doc.addPage([w, h]);
    y = h - m;
    cabecera();
  }
  function tabla() {
    reservar(32);
    p.drawRectangle({ x: m, y: y - 23, width: util, height: 23, color: fondo });
    texto("Descripción / afectación", m + 5, y - 15, 8, bold);
    derecha("Cant.", m + 267, y - 15, 8, bold);
    derecha(
      d.precioConIgv ? "P. unit.*" : "P. unit.",
      m + 347,
      y - 15,
      8,
      bold,
    );
    derecha("Desc.", m + 427, y - 15, 8, bold);
    derecha("Importe", w - m - 5, y - 15, 8, bold);
    y -= 25;
  }
  cabecera();
  parrafo("Fecha: " + d.fecha);
  parrafo("Cliente: " + d.cliente, 10, bold);
  if (d.documento) parrafo("DNI / RUC: " + d.documento);
  if (d.telefono) parrafo("Teléfono: " + d.telefono);
  if (d.vehiculo) parrafo("Vehículo: " + d.vehiculo);
  if (d.vigencia) parrafo("Vigencia: " + d.vigencia);
  if (d.estado) parrafo(d.estado, 9, bold);
  if (d.precioConIgv)
    parrafo("* Precios e importes de línea con IGV cuando corresponde.", 8);
  y -= 7;
  tabla();
  for (const l of d.lineas) {
    const filas = partir(
      l.descripcion + (l.afectacion ? " (" + l.afectacion + ")" : ""),
      normal,
      9,
      185,
    );
    let primero = true;
    for (const fila of filas) {
      if (y - 30 < m + 18) {
        reservar(30);
        tabla();
      }
      const alto = primero ? 25 : 14;
      texto(fila, m + 5, y - 12);
      if (primero) {
        derecha(l.cantidad, m + 267, y - 12, 8);
        derecha(unidadPdf(l.unidad), m + 267, y - 23, 7);
        derecha(moneda(l.precio), m + 347, y - 12, 8);
        derecha(moneda(l.descuento), m + 427, y - 12, 8);
        derecha(moneda(l.total), w - m - 5, y - 12, 8, bold);
        primero = false;
      }
      y -= alto;
    }
    y -= 3;
    p.drawLine({
      start: { x: m, y },
      end: { x: w - m, y },
      thickness: 0.5,
      color: gris,
    });
  }
  reservar(104);
  y -= 10;
  for (const [k, n] of [
    ["Subtotal", d.subtotal],
    ["IGV", d.igv],
    ["Descuento incluido", d.descuento ?? 0],
    ["Total", d.total],
  ] as const) {
    texto(k, w - m - 210, y - 12, 11, bold);
    derecha(moneda(n), w - m, y - 12, 11, bold);
    y -= 20;
  }
  if (d.condiciones) {
    parrafo("Condiciones comerciales", 10, bold);
    parrafo(d.condiciones);
  }
  if (d.garantia) {
    parrafo("Garantía", 10, bold);
    parrafo(d.garantia);
  }
  if (d.cuentas?.trim()) {
    parrafo("Datos bancarios para el pago", 10, bold);
    parrafo(d.cuentas);
  }
  if (d.aceptacion) parrafo(d.aceptacion, 9, bold);
  if (d.firmaAceptacion !== false) {
    reservar(60);
    y -= 28;
    p.drawLine({
      start: { x: m, y },
      end: { x: m + 200, y },
      thickness: 0.8,
      color: gris,
    });
    texto("Firma de aceptación del cliente", m, y - 15, 9);
  }
  const paginas = doc.getPages();
  paginas.forEach((pagina, i) =>
    pagina.drawText(
      "Cotización | Página " + (i + 1) + " de " + paginas.length,
      { x: m, y: 22, size: 8, font: normal, color: gris },
    ),
  );
  return doc.save();
}

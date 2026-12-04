import type { PDFImage, PDFPage } from "pdf-lib";

/** Identidad visual de documentos internos; se dibuja antes del contenido. */
export function marcaAguaEmpresa(pagina: PDFPage, logo: PDFImage) {
  const { width, height } = pagina.getSize();
  const escala = Math.min(
    (width * 0.6) / logo.width,
    (height * 0.36) / logo.height,
  );
  const w = logo.width * escala,
    h = logo.height * escala;
  pagina.drawImage(logo, {
    x: (width - w) / 2,
    y: (height - h) / 2,
    width: w,
    height: h,
    opacity: 0.065,
  });
}

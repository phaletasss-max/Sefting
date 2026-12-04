import { PDFDocument, StandardFonts, rgb, type PDFFont } from "pdf-lib";
import { marcaAguaEmpresa } from "./marca-agua-pdf.ts";

function printable(text: string, font: PDFFont) {
  return [...text.replace(/\s+/g, " ")]
    .map((char) => {
      try {
        font.encodeText(char);
        return char;
      } catch {
        return "?";
      }
    })
    .join("");
}
function wrap(text: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let current = "";
  for (const ch of printable(text, font)) {
    if (font.widthOfTextAtSize(current + ch, size) > width) {
      const split = current.lastIndexOf(" ");
      if (split > 0) {
        lines.push(current.slice(0, split));
        current = current.slice(split + 1) + ch;
      } else {
        lines.push(current);
        current = ch;
      }
    } else current += ch;
  }
  if (current.trim()) lines.push(current.trim());
  return lines;
}
export async function documentPdf(
  title: string,
  lines: string[],
  logo?: Uint8Array,
  empresa?: { nombre: string; ruc: string },
) {
  const document = await PDFDocument.create();
  document.setTitle(title);
  document.setAuthor("Sefting");
  const normal = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);
  const image = logo ? await document.embedPng(logo) : null;
  const burgundy = rgb(0.49, 0.07, 0.16);
  function newPage() {
    const p = document.addPage([595.28, 841.89]);
    if (image) {
      marcaAguaEmpresa(p, image);
      const escala = Math.min(34 / image.width, 34 / image.height);
      p.drawImage(image, {
        x: 44,
        y: 806 - image.height * escala,
        width: image.width * escala,
        height: image.height * escala,
      });
    }
    p.drawText(empresa ? printable(empresa.nombre, bold) : "SEFTING", {
      x: image ? 83 : 44,
      y: 785,
      size: empresa
        ? Math.min(
            13,
            460 /
              Math.max(
                1,
                bold.widthOfTextAtSize(printable(empresa.nombre, bold), 1),
              ),
          )
        : 16,
      font: bold,
      color: burgundy,
    });
    if (empresa)
      p.drawText("RUC: " + empresa.ruc, {
        x: image ? 83 : 44,
        y: 771,
        size: 9,
        font: normal,
        color: burgundy,
      });
    p.drawLine({
      start: { x: 44, y: 761 },
      end: { x: 551, y: 761 },
      thickness: 1,
      color: burgundy,
    });
    p.drawText(printable(title, bold), {
      x: 44,
      y: 725,
      size: 22,
      font: bold,
      color: rgb(0.1, 0.1, 0.12),
    });
    return p;
  }
  let page = newPage(),
    y = 685;
  for (const value of lines) {
    for (const line of wrap(value, normal, 12, 507)) {
      if (y < 65) {
        page = newPage();
        y = 685;
      }
      page.drawText(line, {
        x: 44,
        y,
        size: 12,
        font: normal,
        color: rgb(0.14, 0.14, 0.16),
      });
      y -= 18;
    }
    y -= 9;
  }
  return document.save();
}

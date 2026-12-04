import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import {
  renderCotizacion,
  type DocumentoCotizacion,
} from "../src/lib/sistema/cotizacion-pdf.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
test("PDF de cotización: logo, A4 y paginación de 100 líneas", async () => {
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const d: DocumentoCotizacion = {
    empresa: {
      nombre: "Empresa ficticia",
      ruc: "00000000000",
      direccion: "Dirección ficticia",
      telefono: "",
    },
    referencia: "PRUEBA",
    fecha: "04/12/2026",
    cliente: "Cliente de prueba",
    prueba: true,
    lineas: Array.from({ length: 100 }, () => ({
      descripcion: "Servicio de prueba " + "X".repeat(240),
      cantidad: "1",
      unidad: "NIU",
      precio: 118,
      descuento: 0,
      total: 118,
    })),
    subtotal: 10000,
    igv: 1800,
    total: 11800,
  };
  const pdf = await PDFDocument.load(await renderCotizacion(d, logo));
  assert.ok(pdf.getPageCount() > 1);
  assert.ok(
    pdf
      .getPages()
      .every(
        (p) =>
          Math.abs(p.getWidth() - 595.28) < 1 &&
          Math.abs(p.getHeight() - 841.89) < 1,
      ),
  );
  assert.equal(pdf.getTitle(), "Cotización de prueba");
  const oficial = await PDFDocument.load(
    await renderCotizacion(
      {
        ...d,
        prueba: false,
        lineas: d.lineas.slice(0, 1),
        subtotal: 100,
        igv: 18,
        total: 118,
      },
      logo,
    ),
  );
  assert.equal(oficial.getTitle(), "Cotización de servicio");
  assert.equal(oficial.getPageCount(), 1);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import {
  evaluarTopeCompra,
  validarDocumentoCompra,
  type CabeceraCompra,
  type LineaCompra,
} from "../src/lib/sistema/compra-control.ts";
import { renderCompra } from "../src/lib/sistema/compra-pdf.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
const c: CabeceraCompra = {
  id: "00000000-0000-4000-8000-000000000001",
  numero: 1,
  proveedor_nombre: "Proveedor ficticio",
  total: 25.01,
  creada_en: "2026-12-04T15:00:00Z",
  recibida_en: null,
  anulada: null,
  motivo_anulacion: null,
  referencia_proveedor: null,
  vence: null,
};
const l: LineaCompra = {
  id: "00000000-0000-4000-8000-000000000002",
  producto_nombre: "Repuesto ficticio",
  almacen: "A",
  cantidad: 2.001,
  costo_unitario: 12.5,
  subtotal: 25.01,
};
test("tope ficticio: vendedor dentro del límite, admin para exceso", () => {
  assert.deepEqual(evaluarTopeCompra(2501, "25.01", "vendedor"), {
    requiereAdmin: false,
    puedeAprobar: true,
  });
  assert.deepEqual(evaluarTopeCompra(2501, "25", "vendedor"), {
    requiereAdmin: true,
    puedeAprobar: false,
  });
  assert.equal(evaluarTopeCompra(2501, "25", "admin")?.puedeAprobar, true);
  assert.equal(evaluarTopeCompra(2501, "", "admin"), null);
});
test("documento rechaza inconsistencias, duplicados y detalle vacío", () => {
  assert.ok(validarDocumentoCompra(c, [l]));
  assert.equal(validarDocumentoCompra({ ...c, total: 25 }, [l]), false);
  assert.equal(validarDocumentoCompra(c, [{ ...l, subtotal: 25 }]), false);
  assert.equal(validarDocumentoCompra(c, [l, l]), false);
  assert.equal(validarDocumentoCompra(c, []), false);
});
test("PDF de orden con logo, título y páginas A4", async () => {
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const lineas = Array.from({ length: 20 }, (_, i) => ({
    ...l,
    id: "00000000-0000-4000-8000-" + String(i + 2).padStart(12, "0"),
    producto_nombre: "Repuesto ficticio " + i + " " + "detalle ".repeat(25),
  }));
  const bytes = await renderCompra(
    { ...c, total: 500.2 },
    lineas,
    { nombre: "Empresa ficticia", ruc: "00000000000" },
    logo,
  );
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getTitle(), "Orden de compra OC-1");
  assert.ok(pdf.getPageCount() > 1);
  assert.ok(pdf.getPages().every((p) => Math.abs(p.getWidth() - 595.28) < 1));
});

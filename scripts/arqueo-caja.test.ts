import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calcularArqueo,
  validarArqueo,
  denominaciones,
  etiquetaDiferencia,
} from "../src/lib/sistema/arqueo-caja.ts";
test("arqueo en céntimos de todas las denominaciones", () => {
  const c = Object.fromEntries(denominaciones.map((d) => [d, "1"]));
  assert.deepEqual(calcularArqueo(c, 38880), {
    contado: 38880,
    esperado: 38880,
    diferencia: 0,
  });
});
test("faltante y sobrante necesitan explicación", () => {
  assert.equal(validarArqueo({ 100: "1" }, 200, "").ok, false);
  assert.equal(validarArqueo({ 100: "3" }, 200, "  ").ok, false);
  assert.deepEqual(validarArqueo({ 100: "1" }, 200, "Faltante de prueba"), {
    ok: true,
    contado: 100,
    esperado: 200,
    diferencia: -100,
  });
  assert.equal(etiquetaDiferencia(100), "Sobrante");
  assert.equal(validarArqueo({}, 0, "").ok, true);
});
test("rechaza decimales, negativos y exceso de importe", () => {
  for (const v of ["-1", "1.5", "1e3", "999999999"])
    assert.equal(calcularArqueo({ 20000: v }, 0), null);
  assert.equal(calcularArqueo({ 20000: "99999999" }, 0), null);
});

import { PDFDocument } from "pdf-lib";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
import { renderArqueo } from "../src/lib/sistema/arqueo-pdf.ts";
test("arqueo de cierre genera PDF A4 con logo", async () => {
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const bytes = await renderArqueo(
    {
      id: "prueba",
      operador: "Operador ficticio",
      abierta: "2026-12-04T13:00:00Z",
      cerrada: "2026-12-04T19:00:00Z",
      apertura: 100,
      cobros_efectivo: 50,
      cobros_otros_medios: 30,
      ingresos_efectivo: 10,
      retiros_efectivo: 20,
      efectivo_esperado: 140,
      efectivo_contado: 139,
      diferencia: -1,
      explicacion: "Faltante de prueba",
      denominaciones: [
        { denominacion: 100, cantidad: 1, importe: 100 },
        { denominacion: 20, cantidad: 1, importe: 20 },
        { denominacion: 10, cantidad: 1, importe: 10 },
        { denominacion: 5, cantidad: 1, importe: 5 },
        { denominacion: 2, cantidad: 2, importe: 4 },
        { denominacion: 0.5, cantidad: 0, importe: 0 },
      ],
    },
    { nombre: "Empresa ficticia", ruc: "00000000000" },
    logo,
  );
  const pdf = await PDFDocument.load(bytes);
  assert.equal(pdf.getTitle(), "Arqueo y cierre de caja");
  assert.ok(pdf.getPages().every((p) => Math.abs(p.getWidth() - 595.28) < 1));
});

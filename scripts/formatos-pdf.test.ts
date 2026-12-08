import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SIN_DATO,
  cantidadPdf,
  fechaHoraPdf,
  fechaLargaPdf,
  fechaPdf,
  horaPdf,
  importePdf,
  kmPdf,
  montoPdf,
  numeroDocumentoPdf,
  numeroSeriePdf,
  referenciaPdf,
  renglonesPdf,
  solesPdf,
  textoPdf,
  unidadPdf,
} from "../src/lib/sistema/formatos-pdf.ts";

test("formatos PDF: fechas en hora de Lima", () => {
  // 03:00 UTC del 8 es todavía 7 de diciembre en Lima (UTC-5).
  assert.equal(fechaPdf("2026-12-08T03:00:00Z"), "07/12/2026");
  // Una fecha sin hora no se corre al día anterior.
  assert.equal(fechaPdf("2026-12-08"), "08/12/2026");
  assert.equal(fechaPdf(new Date("2026-01-02T15:00:00Z")), "02/01/2026");
  assert.equal(horaPdf("2026-12-08T19:05:00Z"), "14:05");
  assert.equal(horaPdf("2026-12-08"), SIN_DATO);
  assert.equal(fechaHoraPdf("2026-12-08T19:05:00Z"), "08/12/2026 14:05");
  assert.equal(fechaHoraPdf("2026-12-08"), "08/12/2026");
  assert.equal(fechaLargaPdf("2026-12-08"), "8 de diciembre de 2026");
  for (const vacio of [null, undefined, "", "no es fecha"]) {
    assert.equal(fechaPdf(vacio), SIN_DATO);
    assert.equal(fechaHoraPdf(vacio), SIN_DATO);
  }
  assert.equal(fechaPdf(null, "Sin fecha"), "Sin fecha");
});

test("formatos PDF: montos, cantidades y kilometraje", () => {
  assert.equal(montoPdf(1234.5), "1,234.50");
  assert.equal(montoPdf("10"), "10.00");
  assert.equal(solesPdf(1234.5), "S/ 1,234.50");
  assert.equal(solesPdf(-12), "-S/ 12.00");
  assert.equal(solesPdf(-0.001), "S/ 0.00");
  assert.equal(importePdf(99.9, "USD"), "US$ 99.90");
  assert.equal(solesPdf(null), SIN_DATO);
  assert.equal(solesPdf("abc"), SIN_DATO);
  assert.equal(cantidadPdf(2), "2");
  assert.equal(cantidadPdf("1.50"), "1.5");
  assert.equal(cantidadPdf(0.1255), "0.126");
  assert.equal(kmPdf(12345.6), "12,346 km");
  assert.equal(kmPdf(null), SIN_DATO);
});

test("formatos PDF: unidades legibles", () => {
  assert.equal(unidadPdf("NIU"), "UND");
  assert.equal(unidadPdf("zz"), "SERV");
  assert.equal(unidadPdf("GLL"), "GAL");
  assert.equal(unidadPdf("XYZ"), "XYZ");
  assert.equal(unidadPdf(null), "");
});

test("formatos PDF: números de documento sin UUID", () => {
  assert.equal(numeroDocumentoPdf("COT", 12), "COT-000012");
  assert.equal(numeroDocumentoPdf("OC", "1"), "OC-000001");
  assert.equal(numeroDocumentoPdf("OC", null), "Sin número");
  assert.equal(numeroDocumentoPdf("OC", 1.5), "Sin número");
  assert.equal(numeroSeriePdf("nv01", 1), "NV01-000001");
  assert.equal(numeroSeriePdf("F001", 123, 8), "F001-00000123");
  assert.equal(numeroSeriePdf("", 1), "Sin número");
  assert.equal(
    referenciaPdf("3f2a9c1b-0d4e-4c5a-9b7e-1a2b3c4d5e6f"),
    "Ref. 3F2A9C1B",
  );
  assert.equal(referenciaPdf("abc"), SIN_DATO);
  assert.equal(referenciaPdf(null), SIN_DATO);
});

test("formatos PDF: textos y renglones", () => {
  assert.equal(textoPdf("  Hola  "), "Hola");
  assert.equal(textoPdf("   "), SIN_DATO);
  assert.deepEqual(
    renglonesPdf("BCP 123\r\nBBVA 456\n\n\n\nGarantía:  6 meses  \n\n"),
    ["BCP 123", "BBVA 456", "", "Garantía: 6 meses"],
  );
  assert.deepEqual(renglonesPdf("\n\nUno"), ["Uno"]);
  assert.deepEqual(renglonesPdf(null), []);
});

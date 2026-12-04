import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import {
  construirCuenta,
  type VentaCuenta,
} from "../src/lib/sistema/estado-cuenta.ts";
import { renderEstadoCuenta } from "../src/lib/sistema/estado-cuenta-pdf.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
const f = "2026-12-04T13:00:00Z",
  v: VentaCuenta = {
    id: "v1",
    numero: 1,
    registrada: f,
    total: 300,
    cobrado: 100,
    cobrado_bruto: 100,
    devuelto: 0,
    saldo: 200,
    anulada: null,
  },
  c = {
    id: "c1",
    venta_id: "v1",
    importe: 100,
    registrado: "2026-12-04T14:00:00Z",
    medio: "efectivo",
  };
test("saldo coincide con venta y cobro registrado", () => {
  const r = construirCuenta([v], [c], []);
  assert.equal(r?.saldo, 20000);
  assert.equal(r?.movimientos.at(-1)?.saldo, 20000);
  assert.equal(construirCuenta([v], [], []), null);
  assert.equal(construirCuenta([{ ...v, saldo: 199 }], [c], []), null);
});
test("anulación y devolución no se descuentan dos veces", () => {
  const d = {
    id: "d1",
    venta_id: v.id,
    importe: 100,
    registrada: "2026-12-04T15:00:00Z",
  };
  const r = construirCuenta(
    [{ ...v, cobrado: 0, devuelto: 100, saldo: 0, anulada: d.registrada }],
    [c],
    [d],
  );
  assert.equal(r?.saldo, 0);
  assert.equal(r?.movimientos.at(-1)?.saldo, 0);
  assert.equal(r?.movimientos.length, 4);
  assert.equal(construirCuenta([], [], [])?.saldo, 0);
});
test("estado de cuenta PDF A4 con logo y cabecera de empresa", async () => {
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const r = construirCuenta([v], [c], []);
  assert.ok(r);
  const pdf = await PDFDocument.load(
    await renderEstadoCuenta(
      r,
      { nombre: "Cliente ficticio", documento: null },
      { nombre: "Empresa ficticia", ruc: "00000000000" },
      logo,
      f,
    ),
  );
  assert.equal(pdf.getTitle(), "Estado de cuenta del cliente");
  assert.ok(pdf.getPages().every((p) => Math.abs(p.getWidth() - 595.28) < 1));
});

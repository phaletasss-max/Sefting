import assert from "node:assert/strict";
import { test } from "node:test";
import {
  convertirCentimos,
  crearVentaMoneda,
  agregarCobroMoneda,
  resumenMoneda,
  tasaEntera,
} from "../src/lib/sistema/moneda-borrador.ts";
test("conversiones exactas y redondeo half up en céntimos", () => {
  assert.equal(convertirCentimos(10000, "USD", "PEN", "3.50"), 35000);
  assert.equal(convertirCentimos(35000, "PEN", "USD", "3.50"), 10000);
  assert.equal(convertirCentimos(1, "USD", "PEN", "3.5"), 4);
  assert.equal(tasaEntera("0"), null);
  assert.equal(tasaEntera("3.1234567"), null);
  assert.equal(convertirCentimos(999999999999, "USD", "PEN", "4"), null);
});
test("venta USD con cobros PEN a tasas distintas conserva deuda original", () => {
  const v = crearVentaMoneda("USD", "100", "3.50", "2026-12-04")!;
  assert.ok(v);
  const a = agregarCobroMoneda(v, {
    moneda: "PEN",
    importe: "180",
    tasa: "3.60",
    fecha: "2026-12-05",
  });
  assert.ok(a.ok);
  assert.equal(resumenMoneda(a.venta).saldo, 5000);
  const b = agregarCobroMoneda(a.venta, {
    moneda: "USD",
    importe: "50",
    tasa: "3.70",
    fecha: "2026-12-06",
  });
  assert.ok(b.ok);
  assert.deepEqual(resumenMoneda(b.venta), {
    saldo: 0,
    aplicado: 10000,
    recibidoPen: 36500,
    saldoHistoricoPen: 0,
    aplicadoHistoricoPen: 35000,
    diferenciaReferencial: 1500,
  });
  assert.equal(
    agregarCobroMoneda(b.venta, {
      moneda: "USD",
      importe: "1",
      tasa: "3.70",
      fecha: "2026-12-06",
    }).ok,
    false,
  );
});
test("rechaza sobrepago, fecha inválida y cobro retroactivo", () => {
  const v = crearVentaMoneda("PEN", "350", "3.50", "2026-12-04")!;
  assert.equal(crearVentaMoneda("PEN", "350", "0", "2026-12-04"), null);
  for (const d of [
    { importe: "101", fecha: "2026-12-04" },
    { importe: "100", fecha: "2026-02-30" },
    { importe: "100", fecha: "2026-12-03" },
  ])
    assert.equal(
      agregarCobroMoneda(v, { moneda: "USD", tasa: "3.50", ...d }).ok,
      false,
    );
  const a = agregarCobroMoneda(v, {
    moneda: "USD",
    importe: "100",
    fecha: "2026-12-04",
    tasa: "3.50",
  });
  assert.ok(a.ok);
  assert.equal(resumenMoneda(a.venta).saldo, 0);
});

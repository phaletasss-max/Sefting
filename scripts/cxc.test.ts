import assert from "node:assert/strict";
import { test } from "node:test";
import {
  antiguedad,
  filtrosCxc,
  reporteCxc,
  type VentaCxc,
} from "../src/lib/sistema/cxc.ts";
const hoy = "2026-12-04";
const v: VentaCxc = {
  id: "00000000-0000-4000-8000-000000000001",
  numero: 1,
  cliente: "Cliente ficticio",
  clienteId: "c1",
  documento: null,
  placa: null,
  registrada: "2026-12-04T05:00:00Z",
  total: 300,
  saldo: 200,
  anulada: null,
};
test("tramos y medianoche Lima", () => {
  for (const [dias, tramo] of [
    [0, 0],
    [30, 0],
    [31, 1],
    [60, 1],
    [61, 2],
    [90, 2],
    [91, 3],
  ]) {
    const d = new Date("2026-12-04T05:00:00Z");
    d.setUTCDate(d.getUTCDate() - dias);
    assert.deepEqual(antiguedad(d.toISOString(), hoy), { dias, tramo });
  }
  assert.deepEqual(antiguedad("2026-12-04T04:59:00Z", hoy), {
    dias: 1,
    tramo: 0,
  });
});
test("saldo consolidado, filtro y clientes distintos con mismo nombre", () => {
  const r = reporteCxc(
    [
      v,
      {
        ...v,
        id: "2",
        clienteId: "c2",
        saldo: 100,
        registrada: "2026-08-01T05:00:00Z",
      },
    ],
    hoy,
    filtrosCxc({ tramo: "3" }),
  );
  assert.equal(r?.total, 30000);
  assert.equal(r?.totalFiltrado, 10000);
  assert.equal(r?.clientes[0].clienteId, "c2");
  assert.deepEqual(r?.saldos, [0, 0, 0, 10000]);
  const todos = reporteCxc(
    [v, { ...v, id: "2", clienteId: "c2" }],
    hoy,
    filtrosCxc({}),
  );
  assert.equal(todos?.clientes.length, 2);
});
test("rechaza duplicados, saldo inconsistente y fecha futura", () => {
  assert.equal(reporteCxc([v, v], hoy, filtrosCxc({})), null);
  assert.equal(reporteCxc([{ ...v, saldo: 301 }], hoy, filtrosCxc({})), null);
  assert.equal(
    reporteCxc(
      [{ ...v, registrada: "2026-12-05T05:00:00Z" }],
      hoy,
      filtrosCxc({}),
    ),
    null,
  );
});

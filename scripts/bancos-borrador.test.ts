import assert from "node:assert/strict";
import { test } from "node:test";
import {
  libroInicial,
  saldosBanco,
  registrarBanco,
  conciliarBanco,
  resumenBanco,
  type LibroBanco,
  type TipoBanco,
} from "../src/lib/sistema/bancos-borrador.ts";
const d = {
  tipo: "deposito" as TipoBanco,
  origen: "A",
  destino: "B",
  importe: "100",
  fecha: "2026-12-04",
  referencia: "REF-01",
};
function agregar(l: LibroBanco, c: Partial<typeof d> = {}) {
  const r = registrarBanco(l, { ...d, ...c });
  assert.ok(r.ok);
  return r.libro;
}
test("depósito y transferencia conservan saldo consolidado", () => {
  const l = agregar(libroInicial());
  assert.deepEqual(saldosBanco(l), { A: 250000, B: 60000, caja: 90000 });
  const m = agregar(l, { tipo: "transferencia", referencia: "REF-02" });
  assert.deepEqual(saldosBanco(m), { A: 240000, B: 70000, caja: 90000 });
  assert.deepEqual(saldosBanco(libroInicial()), {
    A: 250000,
    B: 50000,
    caja: 100000,
  });
});
test("rechaza saldo insuficiente, referencia repetida, misma cuenta, fecha inválida", () => {
  const l = agregar(libroInicial());
  for (const c of [
    { importe: "999999" },
    { referencia: "ref-01" },
    { tipo: "transferencia" as const, destino: "A" },
    { fecha: "2026-02-30" },
    { fecha: "2026-12-03" },
  ])
    assert.equal(
      registrarBanco(l, { ...d, referencia: "REF-02", ...c }).ok,
      false,
    );
});
test("cobros no suman efectivo, pago reduce banco, conciliación independiente", () => {
  let l = agregar(libroInicial(), { tipo: "cobro_yape" });
  l = agregar(l, {
    tipo: "pago_proveedor",
    referencia: "REF-02",
    importe: "20",
  });
  l = agregar(l, {
    tipo: "transferencia",
    referencia: "REF-03",
    importe: "10",
  });
  assert.deepEqual(saldosBanco(l), { A: 247000, B: 61000, caja: 100000 });
  assert.equal(resumenBanco(l, "A", "2026-12")?.pendientes, 2);
  l = conciliarBanco(l, 3, "A", true);
  assert.equal(resumenBanco(l, "A", "2026-12")?.pendientes, 1);
  assert.equal(resumenBanco(l, "B", "2026-12")?.pendientes, 2);
  assert.equal(resumenBanco(l, "A", "2027-01")?.apertura, 247000);
});

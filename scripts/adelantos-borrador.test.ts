import assert from "node:assert/strict";
import { test } from "node:test";
import {
  libroAdelantosInicial,
  nuevoAdelanto,
  cambiarAdelantos,
  resumenAdelantos,
  type ResultadoAdelanto,
} from "../src/lib/sistema/adelantos-borrador.ts";
const d = {
  importe: "100",
  medio: "efectivo" as const,
  operacion: "REF-1",
  fecha: "2026-12-04",
};
function ok(r: ResultadoAdelanto) {
  assert.ok(r.ok);
  return r.libro;
}
test("adelanto 100 aplica a venta 300 con saldo 200 sin duplicar ingreso", () => {
  const l = ok(nuevoAdelanto(libroAdelantosInicial(), d));
  const v = ok(cambiarAdelantos(l, "venta"));
  assert.equal(resumenAdelantos(v).saldo, 20000);
  assert.equal(resumenAdelantos(v).recibido, 10000);
  assert.equal(resumenAdelantos(v).aplicado, 10000);
  assert.equal(v.adelantos[0].fecha, d.fecha);
  assert.equal(cambiarAdelantos(v, "venta").ok, false);
  assert.equal(nuevoAdelanto(v, d).ok, false);
});
test("anulación resuelve devoluciones y saldo a favor una sola vez", () => {
  let l = ok(nuevoAdelanto(libroAdelantosInicial(), d));
  l = ok(nuevoAdelanto(l, { ...d, operacion: "REF-2" }));
  l = ok(cambiarAdelantos(l, "anular"));
  l = ok(cambiarAdelantos(l, "devolver", 1));
  l = ok(cambiarAdelantos(l, "favor", 2));
  const r = resumenAdelantos(l);
  assert.equal(r.neto, 10000);
  assert.equal(r.favor, 10000);
  assert.equal(r.devuelto, 10000);
  assert.equal(r.disponible, 0);
  assert.equal(cambiarAdelantos(l, "devolver", 1).ok, false);
  assert.equal(cambiarAdelantos(l, "venta").ok, false);
});
test("bloquea sobrepago, operación repetida y medios digitales sin referencia", () => {
  const l = ok(nuevoAdelanto(libroAdelantosInicial(), d));
  assert.equal(nuevoAdelanto(l, d).ok, false);
  assert.equal(
    nuevoAdelanto(l, { ...d, importe: "200.01", operacion: "REF-2" }).ok,
    false,
  );
  assert.equal(
    nuevoAdelanto(l, { ...d, medio: "yape", operacion: "" }).ok,
    false,
  );
  assert.equal(
    nuevoAdelanto(l, { ...d, fecha: "2026-02-30", operacion: "REF-2" }).ok,
    false,
  );
});

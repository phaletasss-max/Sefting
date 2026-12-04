import assert from "node:assert/strict";
import { test } from "node:test";
import {
  suspenderVenta,
  leerSuspendidas,
  claveSuspendidas,
  validarLineas,
} from "../src/lib/sistema/ventas-suspendidas.ts";
const id = "00000000-0000-4000-8000-000000000001",
  ahora = 100000000;
const l = {
  producto_id: "p1",
  nombre: "Filtro ficticio",
  unidad: "UND",
  almacen: "A",
  existencia: 5,
  precio: 12.5,
  cantidad: "2",
};
test("suspende y recupera líneas sin alterar el carrito original", () => {
  const lineas = [{ ...l }];
  const v = suspenderVenta([], id, lineas, ahora)!;
  assert.ok(v);
  lineas[0].cantidad = "3";
  assert.equal(
    leerSuspendidas(JSON.stringify(v), ahora + 1)[0].lineas[0].cantidad,
    "2",
  );
  assert.equal(suspenderVenta(v, id, lineas, ahora)?.length, 1);
});
test("aislamiento de claves por operador y cliente; caducidad y datos dañados", () => {
  assert.notEqual(claveSuspendidas("a", ""), claveSuspendidas("b", ""));
  assert.notEqual(claveSuspendidas("a", "c1"), claveSuspendidas("a", "c2"));
  const v = suspenderVenta([], id, [l], ahora)!;
  assert.deepEqual(leerSuspendidas(JSON.stringify(v), ahora + 8 * 3600000), []);
  assert.deepEqual(leerSuspendidas("{mal", ahora), []);
  assert.deepEqual(leerSuspendidas(JSON.stringify(v), ahora - 1), []);
});
test("rechaza líneas vacías, repetidas y cantidades inválidas", () => {
  assert.equal(validarLineas([]), false);
  assert.equal(validarLineas([l, l]), false);
  assert.equal(validarLineas([{ ...l, cantidad: "0" }]), false);
  assert.equal(validarLineas([{ ...l, cantidad: "1.0001" }]), false);
  assert.equal(validarLineas([{ ...l, cantidad: "10" }]), true);
  assert.equal(suspenderVenta([], id, [{ ...l, precio: 0 }], ahora), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validarDanos,
  zonasDano,
  tiposDano,
  vistasLaterales,
  marcasLaterales,
} from "../src/lib/sistema/danos-vehiculo.ts";
test("mapa admite todos los tipos en todas las zonas y daños repetidos", () => {
  for (const [zona] of zonasDano)
    for (const [tipo] of tiposDano)
      assert.deepEqual(validarDanos([{ zona, tipo, observacion: " golpe " }]), [
        { zona, tipo, observacion: "golpe" },
      ]);
  const d = { zona: "capo", tipo: "rayon", observacion: "Raya" };
  assert.equal(validarDanos([d, d]).length, 2);
  assert.throws(() => validarDanos(Array(31).fill(d)));
  assert.throws(() => validarDanos([{ ...d, observacion: " " }]));
  assert.throws(() => validarDanos([{ ...d, observacion: "x".repeat(301) }]));
  assert.throws(() => validarDanos([{ ...d, zona: "inventada" }]));
});

test("las vistas laterales reutilizan las zonas persistidas y sus identificadores", () => {
  assert.deepEqual(vistasLaterales.flatMap((v) => v.zonas).sort(), [
    "derecho_delantero",
    "derecho_trasero",
    "izquierdo_delantero",
    "izquierdo_trasero",
  ]);
  for (const v of vistasLaterales)
    for (const k of v.zonas) assert.ok(zonasDano.some((z) => z[0] === k));
  assert.equal(marcasLaterales.length, 2);
  assert.ok(marcasLaterales[0][0] < marcasLaterales[1][0]);
});

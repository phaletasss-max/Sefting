import assert from "node:assert/strict";
import { test } from "node:test";
import {
  lecturaConteo,
  lecturaIdempotente,
  mismaLectura,
  parametrosLecturaIdempotente,
  parametrosLectura,
  resultadoLectura,
} from "../src/lib/sistema/lectura-conteo.ts";
const base = {
  id: "00000000-0000-4000-8000-000000000001",
  codigo: " 00001234 ",
  cantidad: "1",
  modo: "sumar",
};
test("lector conserva ceros iniciales, precisión y modo de captura", () => {
  const p = lecturaConteo.parse(base);
  assert.deepEqual(parametrosLectura(p), {
    p_conteo: base.id,
    p_codigo: "00001234",
    p_cantidad: "1",
    p_sumar: true,
  });
  assert.equal(
    lecturaConteo.safeParse({ ...base, cantidad: "0" }).success,
    false,
  );
  assert.equal(
    lecturaConteo.safeParse({ ...base, cantidad: "0", modo: "reemplazar" })
      .success,
    true,
  );
  assert.equal(
    lecturaConteo.safeParse({ ...base, cantidad: "0.0001" }).success,
    true,
  );
  for (const cantidad of [
    "0.00001",
    "-1",
    "10000000000",
    "9999999999.0001",
    "1e3",
  ])
    assert.equal(lecturaConteo.safeParse({ ...base, cantidad }).success, false);
  assert.equal(
    lecturaConteo.safeParse({ ...base, codigo: "12\n34" }).success,
    false,
  );
});
test("distingue lectura confirmada, rechazo de validación e incertidumbre sin reintento", () => {
  assert.equal(
    resultadoLectura(null, {
      producto_id: "P1",
      nombre: "Filtro",
      contado: "3.125",
    }).tipo,
    "confirmada",
  );
  assert.equal(
    resultadoLectura({ code: "22023", message: "No existe" }, null).tipo,
    "rechazada",
  );
  assert.equal(
    resultadoLectura({ code: "42501", message: "Acceso denegado" }, null).tipo,
    "rechazada",
  );
  assert.equal(
    resultadoLectura({ message: "Network error" }, null).tipo,
    "incierta",
  );
  assert.equal(
    resultadoLectura(null, { nombre: "Filtro", contado: null }).tipo,
    "incierta",
  );
});

test("el reintento conserva UUID y datos exactos de la lectura", () => {
  const solicitud = "00000000-0000-4000-8000-000000000002";
  const pendiente = lecturaIdempotente.parse({ ...base, solicitud });
  const recuperada = lecturaIdempotente.parse(
    JSON.parse(JSON.stringify(pendiente)),
  );
  assert.deepEqual(
    parametrosLecturaIdempotente(recuperada),
    { ...parametrosLectura(pendiente), p_solicitud: solicitud },
  );
  assert.equal(mismaLectura(pendiente, recuperada), true);
  assert.equal(mismaLectura(pendiente, { ...recuperada, cantidad: "2" }), false);
  assert.equal(lecturaIdempotente.safeParse(base).success, false);
});

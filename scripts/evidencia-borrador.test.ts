import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validarFotoLocal,
  maxFotoBytes,
  fotosFaltantes,
  puntoFirma,
} from "../src/lib/sistema/evidencia-borrador.ts";
test("valida formatos y tamaño de evidencia local", () => {
  for (const t of ["image/jpeg", "image/png", "image/webp"])
    assert.equal(validarFotoLocal(t, maxFotoBytes), null);
  assert.ok(validarFotoLocal("image/svg+xml", 1));
  assert.ok(validarFotoLocal("image/jpeg", maxFotoBytes + 1));
  assert.ok(validarFotoLocal("image/jpeg", 0));
});
test("las cinco vistas principales son distintas del detalle opcional", () => {
  assert.equal(fotosFaltantes([]).length, 5);
  assert.deepEqual(
    fotosFaltantes(["frente", "posterior", "izquierda", "derecha", "tablero"]),
    [],
  );
  assert.equal(fotosFaltantes(["dano"]).length, 5);
});
test("las coordenadas de firma respetan escalado y límites", () => {
  const r = { left: 10, top: 20, width: 300, height: 100 };
  assert.deepEqual(puntoFirma(160, 70, r, 600, 200), { x: 300, y: 100 });
  assert.deepEqual(puntoFirma(-10, 150, r, 600, 200), { x: 0, y: 200 });
  assert.equal(puntoFirma(0, 0, { ...r, width: 0 }, 600, 200), null);
});

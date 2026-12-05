import assert from "node:assert/strict";
import { test } from "node:test";
import { diferenciaConteo, resumenConteo } from "../src/lib/sistema/conteos.ts";

test("el resumen del conteo cuenta pendientes, diferencias y el valor neto visible", () => {
  const filas = [
    {
      producto_id: "A",
      nombre: "A",
      unidad: "UND",
      teorico: "10",
      contado: "8",
      diferencia: "-2",
      costo_promedio: "8",
      valor_diferencia: "-16",
    },
    {
      producto_id: "B",
      nombre: "B",
      unidad: "UND",
      teorico: "5",
      contado: "5",
      diferencia: "0",
      costo_promedio: "4",
      valor_diferencia: "0",
    },
    {
      producto_id: "C",
      nombre: "C",
      unidad: null,
      teorico: 3,
      contado: null,
      diferencia: null,
      costo_promedio: null,
      valor_diferencia: null,
    },
  ].map((fila) => diferenciaConteo.parse(fila));
  assert.deepEqual(resumenConteo(filas), {
    pendientes: 1,
    conDiferencia: 1,
    valor: -16,
  });
  // Sin costos (vendedor o caja) no hay valor.
  assert.equal(
    resumenConteo(filas.map((f) => ({ ...f, valor_diferencia: null }))).valor,
    null,
  );
});

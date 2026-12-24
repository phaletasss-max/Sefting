import assert from "node:assert/strict";
import { test } from "node:test";
import { ventasPorRevisar } from "../src/lib/sistema/cpe/por-revisar.ts";

const venta = (n: number) => `00000000-0000-4000-8000-00000000361${n}`;
const fila = (n: number, estado: string, dia = 1) => ({
  venta_id: venta(n),
  estado,
  actualizada: `2026-12-0${dia}T10:00:00+00:00`,
});

test("PT-36.1: cuenta cada venta una sola vez aunque fallen comprobante y nota", () => {
  assert.deepEqual(
    ventasPorRevisar(
      [fila(1, "rechazado"), fila(2, "incierto")],
      [fila(1, "rechazado"), fila(3, "aceptado")],
      [],
    ),
    [venta(1), venta(2)],
  );
  assert.deepEqual(ventasPorRevisar([], [], []), []);
});

test("PT-36.1: una nota rechazada se resuelve con otra posterior que avanzó", () => {
  const rechazada = fila(1, "rechazado", 1);
  assert.deepEqual(
    ventasPorRevisar([], [], [fila(1, "aceptado", 2), rechazada]),
    [],
  );
  // Si la última es la rechazada, sigue pendiente, sin importar el orden de llegada.
  assert.deepEqual(
    ventasPorRevisar([], [], [fila(1, "rechazado", 3), fila(1, "aceptado", 2)]),
    [venta(1)],
  );
});

test("PT-36.1: una respuesta con otro formato se informa como falla", () => {
  assert.equal(ventasPorRevisar(null, [], []), null);
  assert.equal(ventasPorRevisar([], [{ venta_id: "x" }], []), null);
});

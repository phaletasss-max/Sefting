import { test } from "node:test";
import assert from "node:assert/strict";
import {
  diasTaller,
  hitosTaller,
} from "../src/lib/sistema/seguimiento-taller.ts";
test("estancia usa días calendario de Lima y no fechas UTC", () => {
  assert.equal(diasTaller("2026-12-04T04:59:00Z", "2026-12-04T05:00:00Z"), 1);
  assert.equal(diasTaller("2026-12-04T05:00:00Z", "2026-12-05T04:59:00Z"), 0);
  assert.equal(
    diasTaller("2026-12-04T05:00:00Z", "2026-12-04T04:59:00Z"),
    null,
  );
  assert.equal(diasTaller("mal", "2026-12-04T05:00:00Z"), null);
});
test("seguimiento ordena registros y no inventa aprobación ni ejecución por línea", () => {
  const h = hitosTaller({
    ingreso: "2026-12-04T14:00:00Z",
    cotizacion: "2026-12-04T15:00:00Z",
    orden: "2026-12-04T16:00:00Z",
    finalizada: "2026-12-04T19:00:00Z",
    venta: "2026-12-04T20:00:00Z",
    salida: "2026-12-04T21:00:00Z",
    actas: [
      { tipo: "salida", registrada: "2026-12-04T21:00:00Z" },
      { tipo: "ingreso", registrada: "2026-12-04T14:00:00Z" },
    ],
  });
  assert.deepEqual(
    h.map((x) => x.clave),
    [
      "acta-ingreso",
      "visita",
      "cotizacion",
      "orden",
      "finalizada",
      "venta",
      "acta-salida",
      "salida",
    ],
  );
  assert.equal(hitosTaller({ ingreso: "mal", cotizacion: null }).length, 0);
  assert.ok(!h.some((x) => /aprobaci/i.test(x.titulo)));
});

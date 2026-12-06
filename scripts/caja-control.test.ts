import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filtrosCaja,
  validarCobroPrueba,
} from "../src/lib/sistema/caja-control.ts";
test("historial valida fechas y paginación", () => {
  const f = filtrosCaja({
    desde: "2026-02-30",
    hasta: "2026-12-31",
    pagina: "0",
    estado: "x",
    buscar: "%_",
  });
  assert.equal(f.desde, "");
  assert.equal(f.hastaExclusiva, "2027-01-01");
  assert.equal(f.pagina, 1);
  assert.equal(f.estado, "");
  assert.equal(f.buscar, "");
  assert.ok(
    filtrosCaja({ desde: "2026-12-04", hasta: "2026-12-03" }).rangoInvalido,
  );
});
test("Yape y Plin exigen operación en la simulación de adelantos", () => {
  assert.ok(
    validarCobroPrueba({ medio: "yape", importe: "10", operacion: "" }),
  );
  assert.equal(
    validarCobroPrueba({ medio: "plin", importe: "10", operacion: "01" }),
    "",
  );
});

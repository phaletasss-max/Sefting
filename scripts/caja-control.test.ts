import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filtrosCaja,
  resumenMedios,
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
test("Yape y Plin separados sin aumentar efectivo; billetera histórica independiente", () => {
  assert.ok(
    validarCobroPrueba({ medio: "yape", importe: "10", operacion: "" }),
  );
  const r = resumenMedios([
    { medio: "efectivo", importe: "10.20", operacion: "" },
    { medio: "yape", importe: "2.10", operacion: "01" },
    { medio: "plin", importe: "3,05", operacion: "02" },
    { medio: "billetera", importe: "4", operacion: "" },
  ]);
  assert.equal(r?.efectivo, 1020);
  assert.equal(r?.otros, 915);
  assert.equal(r?.total, 1935);
  assert.equal(r?.totales.yape, 210);
  assert.equal(r?.totales.plin, 305);
  assert.equal(r?.totales.billetera, 400);
});

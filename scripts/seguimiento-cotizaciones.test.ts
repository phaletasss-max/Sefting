import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularSeguimiento,
  filtrosSeguimiento,
  hojaSeguimiento,
  type FilaSeguimiento,
} from "../src/lib/sistema/seguimiento-cotizaciones.ts";
const id = "00000000-0000-4000-8000-000000000001";
const base: FilaSeguimiento = {
  id,
  vendedor_id: id,
  estado: "enviada",
  enviada_en: "2026-12-01T10:00:00Z",
  aprobada_en: null,
  rechazada: null,
  vence: "2026-12-10",
  reemplazada_por: null,
};
test("cohorte mensual Lima y vendedor validado", () => {
  const f = filtrosSeguimiento(
    2026,
    undefined,
    id,
    new Date("2026-12-01T04:59:00Z"),
  );
  assert.equal(f.inicio, "2026-11-01");
  assert.equal(f.fin, "2026-12-01");
  assert.equal(f.vendedor, id);
  assert.equal(
    filtrosSeguimiento(2025, "99", "mal", new Date("2026-12-01T05:00:00Z"))
      .inicio,
    "2025-12-01",
  );
});
test("aprobaciones y conversiones, respuesta, expiración y reemplazos", () => {
  const datos: FilaSeguimiento[] = [
    base,
    { ...base, estado: "convertida", aprobada_en: "2026-12-02T10:00:00Z" },
    { ...base, estado: "rechazada", rechazada: "2026-12-01T22:00:00Z" },
    { ...base, reemplazada_por: id },
    { ...base, vence: "2026-12-11" },
  ];
  const m = calcularSeguimiento(datos, "2026-12-07");
  assert.equal(m.enviadas, 5);
  assert.equal(m.tasa, 0.2);
  assert.equal(m.horasPromedio, 18);
  assert.equal(m.porVencer, 1);
  assert.equal(m.reemplazadas, 1);
  assert.equal(calcularSeguimiento([], "2026-12-07").tasa, null);
  const hoja = hojaSeguimiento(
    filtrosSeguimiento(2026, "12", id),
    datos,
    new Map([[id, "Vendedor ficticio"]]),
  );
  assert.equal(hoja.filas[7][5], 20);
  assert.equal(hoja.filas[7][6], 18);
});

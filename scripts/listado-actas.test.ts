import assert from "node:assert/strict";
import { test } from "node:test";
import {
  filtrosActas,
  intervaloActas,
  siguienteDia,
  textoBusquedaActas,
} from "../src/lib/sistema/listado-actas.ts";
test("filtros administrativos normalizan entradas inválidas y columnas", () => {
  const f = filtrosActas({
    tipo: "x",
    pagina: "-1",
    desde: "2026-02-30",
    columnas: "placa,tipo,sql",
    orden: "x",
  });
  assert.equal(f.tipo, "");
  assert.equal(f.pagina, 1);
  assert.equal(f.desde, "");
  assert.deepEqual(f.columnas, ["tipo", "placa"]);
  assert.equal(f.orden, "desc");
});
test("paginación y fechas inclusivas", () => {
  assert.deepEqual(intervaloActas(1), { inicio: 0, fin: 24 });
  assert.deepEqual(intervaloActas(2), { inicio: 25, fin: 49 });
  assert.equal(siguienteDia("2026-12-31"), "2027-01-01");
  assert.equal(
    filtrosActas({ desde: "2026-12-04", hasta: "2026-12-03" }).fechaInvalida,
    true,
  );
  assert.equal(textoBusquedaActas("A_B%,(C)"), "A B C");
});

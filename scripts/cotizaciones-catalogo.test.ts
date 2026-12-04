import assert from "node:assert/strict";
import { test } from "node:test";
import {
  opcionesCatalogo,
  lineaCatalogo,
} from "../src/lib/sistema/cotizaciones-catalogo.ts";
const base = {
  id: "p1",
  nombre: "Filtro ficticio",
  unidad: "UND",
  tipo: "almacenable",
  activo: true,
  precio_minorista: 118,
  sku: "F1",
  costo: 50,
};
test("catálogo excluye inactivos y costos; stock informativo por almacén", () => {
  const r = opcionesCatalogo(
    [
      base,
      { ...base, id: "p2", activo: false },
      { ...base, id: "s1", tipo: "servicio", precio_minorista: null },
    ],
    [
      { producto_id: "p1", almacen: "A", existencia: 2 },
      { producto_id: "p1", almacen: "B", existencia: 0 },
    ],
  );
  assert.equal(r.length, 2);
  assert.equal("costo" in r[0], false);
  assert.equal(r[0].existencias.length, 2);
  assert.equal(r[1].existencias.length, 0);
  assert.equal(lineaCatalogo(r[0]).precio, "118.00");
  assert.equal(lineaCatalogo(r[0]).catalogoId, "p1");
  assert.equal(lineaCatalogo(r[1]).catalogoTipo, "servicio");
  assert.equal(lineaCatalogo(r[1]).precio, "");
});
test("un fallo de consulta no se convierte en stock cero", () => {
  const r = opcionesCatalogo([base], null);
  assert.deepEqual(r[0].existencias, []);
  assert.deepEqual(
    opcionesCatalogo([{ ...base, precio_minorista: -1 }], []),
    [],
  );
});

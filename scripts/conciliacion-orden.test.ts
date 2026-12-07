import { test } from "node:test";
import assert from "node:assert/strict";
import { conciliarOrden } from "../src/lib/sistema/conciliacion-orden.ts";
const id = (n: number) =>
  "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const base = {
  id: id(1),
  estado: "aprobada",
  lineas: [
    {
      id: id(2),
      producto_id: "P01",
      tipo: "almacenable",
      descripcion: "Filtro",
      unidad: "NIU",
      cantidad: "0.1",
    },
    {
      id: id(3),
      producto_id: "P01",
      tipo: "almacenable",
      descripcion: "Filtro",
      unidad: "NIU",
      cantidad: "0.2",
    },
    {
      id: id(4),
      producto_id: null,
      tipo: null,
      descripcion: "Trabajo libre",
      unidad: "SERV",
      cantidad: 1,
    },
  ],
};
const consumos = {
  consumos: [
    {
      id: id(5),
      producto_id: "P01",
      nombre: "Filtro",
      unidad: "NIU",
      cantidad: "0.5",
      devuelta: "0.2",
    },
    {
      id: id(6),
      producto_id: "P02",
      nombre: "Repuesto adicional",
      unidad: "NIU",
      cantidad: 1,
      devuelta: 0,
    },
    {
      id: id(7),
      producto_id: "P01",
      nombre: "Filtro otra unidad",
      unidad: "CAJA",
      cantidad: 1,
      devuelta: 0,
    },
  ],
};
test("concilia cantidades en milésimas sin confundir unidades ni repuestos adicionales", () => {
  const r = conciliarOrden(base, consumos, id(1));
  assert.ok(r);
  assert.equal(r.filas[0].autorizado, 0.3);
  assert.equal(r.filas[0].consumido, 0.3);
  assert.equal(r.filas[0].estado, "coincide");
  assert.equal(r.diferencias, 2);
  assert.equal(r.filas[1].estado, "sin_coincidencia");
  assert.equal(r.filas[2].estado, "sin_coincidencia");
  assert.equal(r.sinVinculo.length, 1);
});
test("rechaza cotización ajena, no aprobada, duplicada o consumo incoherente", () => {
  assert.equal(conciliarOrden(base, consumos, id(99)), null);
  assert.equal(
    conciliarOrden({ ...base, estado: "enviada" }, consumos, id(1)),
    null,
  );
  assert.equal(
    conciliarOrden(
      { ...base, lineas: [base.lineas[0], base.lineas[0]] },
      consumos,
      id(1),
    ),
    null,
  );
  assert.equal(
    conciliarOrden(
      base,
      { consumos: [consumos.consumos[0], consumos.consumos[0]] },
      id(1),
    ),
    null,
  );
  assert.equal(
    conciliarOrden(
      base,
      { consumos: [{ ...consumos.consumos[0], devuelta: 1 }] },
      id(1),
    ),
    null,
  );
});
test("distingue consumo faltante, excedente y devolución total", () => {
  assert.equal(
    conciliarOrden(base, { consumos: [] }, id(1))?.filas[0].estado,
    "faltante",
  );
  assert.equal(
    conciliarOrden(
      base,
      { consumos: [{ ...consumos.consumos[0], devuelta: 0 }] },
      id(1),
    )?.filas[0].estado,
    "exceso",
  );
  assert.equal(
    conciliarOrden(
      base,
      { consumos: [{ ...consumos.consumos[0], devuelta: 0.5 }] },
      id(1),
    )?.filas[0].consumido,
    0,
  );
});

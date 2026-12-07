import { test } from "node:test";
import assert from "node:assert/strict";
import {
  alcancePrincipal,
  consolidarAlcance,
} from "../src/lib/sistema/alcance-venta.ts";
const id = (n: number) =>
  "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const linea = (
  n: number,
  cot: number,
  orden: number,
  subtotal: number,
  igv: number,
) => ({
  id: id(n),
  cotizacion_id: id(cot),
  orden,
  descripcion: "Trabajo ficticio " + n,
  unidad: "SERV",
  producto_id: null,
  tipo: null,
  cantidad: 1,
  precio_unitario: subtotal + igv,
  descuento: 0,
  afectacion: igv ? "gravado" : "exonerado",
  subtotal,
  igv,
  total: subtotal + igv,
});
const p = {
  id: id(1),
  visita_id: id(50),
  orden_id: id(51),
  principal_id: null,
  codigo: "COT-000001",
  version: 1,
  estado: "aprobada",
  reemplazada_por: null,
  presupuesto_global: false,
  subtotal: 150,
  igv: 18,
  total: 168,
  lineas: [linea(2, 1, 1, 100, 18), linea(3, 1, 2, 50, 0)],
};
const a = {
  ...p,
  id: id(4),
  principal_id: id(1),
  codigo: "COT-000002",
  subtotal: 20,
  igv: 3.6,
  total: 23.6,
  lineas: [linea(5, 4, 1, 20, 3.6)],
};
const ctx = {
  visita: id(50),
  orden: id(51),
  principal: id(1),
  cotizaciones: [a, p],
};
const decisiones = [
  { linea_id: id(2), estado: "realizada" },
  { linea_id: id(3), estado: "diferida", motivo: "Cliente pospone el trabajo" },
  { linea_id: id(5), estado: "realizada" },
];
test("consolida original y adicional sin cobrar una línea diferida ni alterar el original", () => {
  const original = JSON.stringify(ctx);
  const r = consolidarAlcance(ctx, decisiones);
  assert.ok(r.ok);
  assert.deepEqual(
    r.realizadas.map((l) => l.id),
    [id(2), id(5)],
  );
  assert.equal(r.total, 141.6);
  assert.equal(r.subtotal, 120);
  assert.equal(r.igv, 21.6);
  assert.equal(r.diferidas.length, 1);
  assert.equal(r.convertible, true);
  assert.equal(JSON.stringify(ctx), original);
});
test("rechaza pendientes, estados sin aprobación, duplicados y relaciones cruzadas", () => {
  assert.equal(consolidarAlcance(ctx, decisiones.slice(0, 2)).ok, false);
  assert.equal(
    consolidarAlcance(ctx, [...decisiones, decisiones[0]]).ok,
    false,
  );
  assert.equal(
    consolidarAlcance(ctx, [
      ...decisiones.slice(0, 2),
      { linea_id: id(99), estado: "realizada" },
    ]).ok,
    false,
  );
  assert.equal(
    consolidarAlcance(
      { ...ctx, cotizaciones: [p, { ...a, estado: "enviada" }] },
      decisiones,
    ).ok,
    false,
  );
  assert.equal(
    consolidarAlcance(
      { ...ctx, cotizaciones: [p, { ...a, orden_id: id(99) }] },
      decisiones,
    ).ok,
    false,
  );
  assert.equal(
    consolidarAlcance(
      { ...ctx, cotizaciones: [p, { ...a, reemplazada_por: id(9) }] },
      decisiones,
    ).ok,
    false,
  );
  assert.equal(
    consolidarAlcance(
      { ...ctx, cotizaciones: [p, { ...a, total: 23.61 }] },
      decisiones,
    ).ok,
    false,
  );
  assert.equal(
    consolidarAlcance(ctx, [
      ...decisiones.slice(0, 2),
      { linea_id: id(5), estado: "parcial", cantidad: 0.5 },
    ]).ok,
    false,
  );
});
test("adaptador de vista real no acepta otra visita ni una cotización convertida", () => {
  assert.ok(alcancePrincipal(p, id(50), id(51), id(1)));
  assert.equal(alcancePrincipal(p, id(99), id(51), id(1)), null);
  assert.equal(
    alcancePrincipal({ ...p, estado: "convertida" }, id(50), id(51), id(1)),
    null,
  );
  const r = consolidarAlcance(
    ctx,
    decisiones.map((d) => ({
      ...d,
      estado: "diferida",
      motivo: "No autorizado para ejecución",
    })),
  );
  assert.ok(r.ok);
  assert.equal(r.total, 0);
  assert.equal(r.convertible, false);
});

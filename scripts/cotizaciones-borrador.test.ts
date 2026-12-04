import assert from "node:assert/strict";
import { test } from "node:test";
import {
  estimarCotizacion,
  estimarLinea,
  lineaVacia,
  filtrosCotizaciones,
  rangoCotizaciones,
} from "../src/lib/sistema/cotizaciones-borrador.ts";
const l = { ...lineaVacia(), descripcion: "Servicio ficticio", precio: "118" };
test("precio incluye IGV y descuento por línea; tasa explícita", () => {
  assert.deepEqual(estimarLinea(l, "18"), {
    subtotal: 10000,
    igv: 1800,
    total: 11800,
    descuento: 0,
  });
  assert.deepEqual(
    estimarLinea({ ...l, afectacion: "exonerado", descuento: "18" }, "18"),
    { subtotal: 10000, igv: 0, total: 10000, descuento: 1800 },
  );
  assert.equal(estimarLinea(l, ""), null);
});
test("tres líneas, redondeo en céntimos y límites", () => {
  const total = estimarCotizacion(
    [
      l,
      { ...l, precio: "0.01", cantidad: "0.5" },
      { ...l, afectacion: "exonerado", precio: "10" },
    ],
    "18",
  );
  assert.deepEqual(total, {
    subtotal: 11001,
    igv: 1800,
    total: 12801,
    descuento: 0,
  });
  assert.equal(estimarLinea({ ...l, cantidad: "0" }, "18"), null);
  assert.equal(estimarLinea({ ...l, descuento: "119" }, "18"), null);
  assert.equal(estimarLinea({ ...l, precio: "1.999" }, "18"), null);
});
test("normaliza filtros y paginación de cotizaciones", () => {
  const f = filtrosCotizaciones({
    desde: "2026-02-30",
    hasta: "2026-12-31",
    estado: "falso",
    pagina: "-1",
    buscar: "%abc_",
  });
  assert.equal(f.desde, "");
  assert.equal(f.hastaExclusiva, "2027-01-01");
  assert.equal(f.pagina, 1);
  assert.equal(f.estado, "");
  assert.deepEqual(rangoCotizaciones(2), { inicio: 25, fin: 49 });
});

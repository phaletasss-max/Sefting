import assert from "node:assert/strict";
import { test } from "node:test";
import {
  estadosCotizacion,
  formularioCotizacion,
  leerLineasCotizacion,
  lineaVacia,
  filtrosCotizaciones,
  rangoCotizaciones,
} from "../src/lib/sistema/cotizaciones.ts";

const id = "00000000-0000-4000-8000-000000000001";
const producto = "SERVICIO-FICTICIO-002";
const linea = {
  ...lineaVacia(),
  descripcion: "Servicio ficticio",
  precio: "118",
};
const formulario = {
  id,
  visita: "",
  cliente: "",
  cliente_libre: "Cliente ficticio",
  vigencia: "7",
  condiciones: "",
  garantia: "",
  lineas: [linea],
};

test("el formulario conserva el catálogo y normaliza los decimales para el RPC", () => {
  const opciones = leerLineasCotizacion(
    JSON.stringify([
      {
        ...linea,
        id: 1,
        producto_id: producto,
        tipo: "servicio",
        cantidad: "1,25",
      },
      { ...linea, id: 2, precio: "18,40" },
    ]),
  );
  const datos = formularioCotizacion.parse({ ...formulario, lineas: opciones });
  assert.deepEqual(datos.lineas, [
    { ...linea, producto_id: producto, tipo: "servicio", cantidad: "1.25" },
    { ...linea, precio: "18.40" },
  ]);
  assert.equal(datos.vigencia, 7);
  assert.equal(leerLineasCotizacion("{"), null);
});

test("el formulario rechaza cantidades o precios inválidos y clientes incompatibles", () => {
  for (const lineas of [
    [{ ...linea, cantidad: "0" }],
    [{ ...linea, cantidad: "100000" }],
    [{ ...linea, precio: "1.999" }],
    [{ ...linea, producto_id: producto }],
  ])
    assert.equal(
      formularioCotizacion.safeParse({ ...formulario, lineas }).success,
      false,
    );
  for (const cambio of [
    { cliente: id },
    { visita: id },
    { cliente_libre: "" },
    { cliente_libre: "A" },
    { vigencia: "366" },
  ])
    assert.equal(
      formularioCotizacion.safeParse({ ...formulario, ...cambio }).success,
      false,
    );
  assert.equal(
    formularioCotizacion.safeParse({
      ...formulario,
      visita: id,
      cliente_libre: "",
    }).success,
    true,
  );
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

test("filtra por estado, vendedor y próximos vencimientos con URL normalizada", () => {
  for (const estado of [...Object.keys(estadosCotizacion), "vigente"]) {
    assert.equal(filtrosCotizaciones({ estado }).estado, estado);
  }
  const vendedor = "7e2cd6a9-8df1-4d7d-87f0-2690b62d3275";
  const f = filtrosCotizaciones({
    estado: "rechazada",
    vendedor: vendedor.toUpperCase(),
    porVencer: "1",
    pagina: "3",
    desde: "2026-11-30",
    hasta: "2026-12-05",
  });
  assert.equal(f.porVencer, true);
  assert.equal(f.estado, "");
  assert.equal(f.vendedor, vendedor);
  assert.equal(f.desde, "2026-11-30");
  assert.equal(f.hastaExclusiva, "2026-12-06");
  assert.equal(f.pagina, 3);
  assert.equal(filtrosCotizaciones({ vendedor: "cualquiera" }).vendedor, "");
  assert.equal(filtrosCotizaciones({ porVencer: "0" }).porVencer, false);
  assert.equal(filtrosCotizaciones({ porVencer: ["1", "0"] }).porVencer, false);
});

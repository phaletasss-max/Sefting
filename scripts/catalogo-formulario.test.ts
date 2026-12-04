import assert from "node:assert/strict";
import { test } from "node:test";
import {
  articulo,
  parametrosArticulo,
} from "../src/lib/sistema/catalogo-formulario.ts";
import {
  hojaCatalogo,
  loteCatalogo,
} from "../src/lib/sistema/catalogo-exportacion.ts";
import { crearXlsx } from "../src/lib/sistema/xlsx.ts";
const datos = {
  id: "prd-11111111-2222-4333-8444-555555555555",
  nuevo: "si",
  tipo: "servicio",
  nombre: "Cambio de aceite",
  categoria: "Taller",
  descripcion: "",
  unidad: "SERV",
  sku: "S-1",
  costo: "",
  precio: "60.00",
  activo: "si",
};
test("alta de servicio desde campos reales del formulario sin marca ni código", () => {
  const form = new FormData();
  for (const [k, v] of Object.entries(datos)) form.append(k, v);
  const p = articulo.parse(Object.fromEntries(form));
  const args = parametrosArticulo(p);
  assert.equal(args.p_marca, "");
  assert.equal(args.p_codigo_barras, "");
  assert.equal(args.p_precio, 60);
  assert.equal(args.p_costo, null);
  assert.equal(args.p_tipo, "servicio");
  assert.equal(
    articulo.safeParse({ ...datos, precio: "60.001" }).success,
    false,
  );
  assert.equal(articulo.safeParse({ ...datos, id: "mal" }).success, false);
  assert.equal(articulo.safeParse({ ...datos, marca: "Marca" }).success, false);
  const legacy = articulo.parse({
    ...datos,
    id: "LEG-1",
    nuevo: "no",
    marca: "Importada",
    codigo_barras: "001",
  });
  assert.equal(parametrosArticulo(legacy).p_marca, "Importada");
});
const raw = {
  id: "p1",
  nombre: "Filtro ficticio",
  categoria: "Repuestos",
  marca: "",
  descripcion: "",
  unidad: "UND",
  tipo: "almacenable",
  activo: true,
  costo: 12,
  precio_minorista: 25,
  sku: "=1+1",
  codigo_barras: "0001",
  total: 1,
};
test("Excel de catálogo omite costo para no administradores y conserva códigos como texto", () => {
  const r = loteCatalogo([raw], "almacenable", null, new Set(), 100);
  assert.ok(r);
  const publica = hojaCatalogo(r.filas, "almacenable", false),
    privada = hojaCatalogo(r.filas, "almacenable", true);
  assert.equal(publica.filas[0].includes("Costo PEN"), false);
  assert.equal(privada.filas[1].includes(12), true);
  const bytes = Buffer.from(crearXlsx([publica])).toString("utf8");
  assert.match(bytes, /inlineStr/);
  assert.match(bytes, /0001/);
  assert.doesNotMatch(bytes, /<f>/);
});
test("exportación rechaza duplicados, tipos incorrectos y totales cambiantes", () => {
  assert.equal(loteCatalogo([raw], "servicio", null, new Set(), 100), null);
  assert.equal(loteCatalogo([raw], "almacenable", 2, new Set(), 100), null);
  assert.equal(
    loteCatalogo([raw], "almacenable", 1, new Set(["p1"]), 100),
    null,
  );
  assert.equal(
    loteCatalogo([raw, raw], "almacenable", null, new Set(), 100),
    null,
  );
});

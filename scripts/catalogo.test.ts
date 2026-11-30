import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { MOSTRAR_PRECIOS } from "../src/content/site.ts";

test("el catálogo solo contiene los campos habilitados para publicación", async () => {
  const required = [
    "slug",
    "nombre",
    "categoria",
    "marca",
    "descripcion",
    "unidad",
    "disponible",
  ];
  const permitted = new Set([
    ...required,
    ...(MOSTRAR_PRECIOS ? ["precioMinorista"] : []),
  ]);
  const catalog: Record<string, unknown>[] = JSON.parse(
    await readFile("src/data/catalogo.public.json", "utf8"),
  );
  assert.ok(Array.isArray(catalog) && catalog.length > 0);
  const slugs = new Set();
  for (const [index, product] of catalog.entries()) {
    for (const key of Object.keys(product))
      assert.ok(
        permitted.has(key),
        `Campo no autorizado en fila ${index + 1}: ${key}`,
      );
    for (const key of required)
      assert.ok(
        Object.hasOwn(product, key),
        `Falta ${key} en fila ${index + 1}`,
      );
    for (const key of required.slice(0, -1))
      assert.equal(typeof product[key], "string");
    assert.equal(product.disponible, true);
    assert.match(String(product.slug), /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    assert.ok(!slugs.has(product.slug), "Slug duplicado");
    slugs.add(product.slug);
    if (Object.hasOwn(product, "precioMinorista")) {
      assert.equal(typeof product.precioMinorista, "number");
      assert.ok(
        Number.isFinite(product.precioMinorista) &&
          Number(product.precioMinorista) >= 0,
      );
    }
  }
});

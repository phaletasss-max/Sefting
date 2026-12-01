import {
  category as mappedCategory,
  compare,
  fold,
  normalizeCatalogRow,
  productName,
  table,
  withSlugs,
} from "./legacy-catalog.ts";
import { access, mkdir, writeFile } from "node:fs/promises";
import { categorias } from "./catalogo-categorias.ts";
import { MOSTRAR_PRECIOS } from "../src/content/site.ts";

const [products, stocks] = await Promise.all([
  table("Productos", [
    "id",
    "nombre",
    "tipo",
    "estado",
    "categoria",
    "marca",
    "descripcion",
    "unidad",
    "precioMinorista",
  ]),
  table("Stock", ["productoId", "fisico"]),
]);
const physical = new Map<string, number>();
for (const row of stocks) {
  const quantity = Number(row.fisico.replace(",", "."));
  if (!row.productoId || !row.fisico || !Number.isFinite(quantity))
    throw new Error("Fila de Stock inválida");
  physical.set(row.productoId, (physical.get(row.productoId) ?? 0) + quantity);
}

const unlisted = new Set<string>();
function category(value: string) {
  if (Object.hasOwn(categorias, value)) return categorias[value];
  unlisted.add(value || "(vacía)");
  return mappedCategory(value);
}
const serviceGroups = new Map<string, string[]>();
const counts = { servicios: 0, combos: 0, sinStock: 0, sinNombre: 0, otros: 0 };
const entries = [];
for (const row of products) {
  if (row.tipo === "servicio") {
    counts.servicios++;
    const group = category(row.categoria);
    serviceGroups.set(group, [
      ...(serviceGroups.get(group) ?? []),
      productName(row.nombre),
    ]);
    continue;
  }
  if (row.tipo === "combo") {
    counts.combos++;
    continue;
  }
  if (row.tipo !== "almacenable" || row.estado !== "activo") {
    counts.otros++;
    continue;
  }
  if ((physical.get(row.id) ?? 0) <= 0) {
    counts.sinStock++;
    continue;
  }
  const item = normalizeCatalogRow(row);
  if (!item.nombre) {
    counts.sinNombre++;
    continue;
  }
  const normalized = {
    ...item,
    categoria: category(row.categoria),
    disponible: true,
  };
  const price = Number(row.precioMinorista.replace(",", "."));
  entries.push({
    ...normalized,
    ...(MOSTRAR_PRECIOS &&
    row.precioMinorista &&
    Number.isFinite(price) &&
    price >= 0
      ? { precioMinorista: price }
      : {}),
  });
}

const catalog = withSlugs(entries.map((product) => ({ public: product }))).map(
  (row) => ({ slug: row.slug, ...row.public }),
);

const bullet = (value: string) =>
  "- " + value.replace(/[\\`*_\[\]<>]/g, "\\$&");
const list = (values: string[]) =>
  values.length ? values.map(bullet).join("\n") : "Ninguno.";
const groups = new Map<string, string[]>();
for (const product of catalog) {
  const key = fold(product.nombre).replace(/[^a-z0-9]/g, "");
  groups.set(key, [...(groups.get(key) ?? []), product.nombre]);
}
const duplicateNames = [...groups.values()]
  .filter((names) => names.length > 1)
  .map((names) => names.join(" / "));
const noPhoto = (
  await Promise.all(
    catalog.map(async (product) => {
      const present = await access(
        `public/media/productos/${product.slug}.webp`,
      ).then(
        () => true,
        () => false,
      );
      return present ? "" : `${product.nombre} (${product.slug}.webp)`;
    }),
  )
).filter(Boolean);
const report = [
  "# Calidad del catálogo",
  "",
  `Se revisaron ${products.length} filas de Productos. Se publicaron ${catalog.length}.`,
  "",
  `- Servicios excluidos — ${counts.servicios}`,
  `- Combos excluidos — ${counts.combos}`,
  `- Almacenables sin existencia física positiva — ${counts.sinStock}`,
  `- Almacenables con existencia positiva y sin nombre — ${counts.sinNombre}`,
  `- Otras filas excluidas — ${counts.otros}`,
  `- Publicados sin marca — ${catalog.filter((p) => p.marca === "Sin marca").length}`,
  `- Publicados sin descripción — ${catalog.filter((p) => !p.descripcion).length}`,
  "",
  "## Categorías sin mapear",
  "",
  list([...unlisted].sort(compare)),
  "",
  "## Nombres duplicados o con diferencias de tildes, espacios y puntuación",
  "",
  list(duplicateNames),
  "",
  "## Unidades por revisar",
  "",
  list(
    catalog
      .filter((p) => !["UND", "LT", "METRO"].includes(p.unidad))
      .map((p) => `${p.nombre} — ${p.unidad || "(vacía)"}`),
  ),
  "",
  "## Productos sin foto",
  "",
  list(noPhoto),
].join("\n");
const detected = [
  "# Servicios detectados",
  "",
  `${counts.servicios} filas agrupadas por categoría.`,
  "",
  ...[...serviceGroups]
    .sort(([a], [b]) => compare(a, b))
    .flatMap(([group, names]) => [
      `## ${group}`,
      "",
      list(names.sort(compare)),
      "",
    ]),
].join("\n");

await mkdir("src/data", { recursive: true });
await Promise.all([
  writeFile(
    "src/data/catalogo.public.json",
    JSON.stringify(catalog, null, 2) + "\n",
  ),
  writeFile("docs/CATALOGO-REPORTE.md", report + "\n"),
  writeFile("docs/SERVICIOS-DETECTADOS.md", detected.trimEnd() + "\n"),
]);
console.log(`${catalog.length} publicados de ${products.length} filas`, counts);

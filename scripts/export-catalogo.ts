import { createHash } from "node:crypto";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { load } from "cheerio";
import { categorias } from "./catalogo-categorias.ts";
import { MOSTRAR_PRECIOS } from "../src/content/site.ts";

const clean = (value: string) => value.replace(/\s+/g, " ").trim();
const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
const compare = (a: string, b: string) =>
  a.localeCompare(b, "es-PE") || (a < b ? -1 : Number(a > b));
const title = (value: string) =>
  value
    .toLocaleLowerCase("es-PE")
    .replace(/(^|\s)\p{L}/gu, (letter) => letter.toLocaleUpperCase("es-PE"));
function productName(value: string) {
  const name = clean(value);
  if (name !== name.toLocaleUpperCase("es-PE")) return name;
  return name
    .split(" ")
    .map((word, index) => {
      if (
        /\d|[^\p{L}]/u.test(word) ||
        /^(GLP|GNV|ABS|OEM|ATF|SUV|CVT|DOT|LED|API|SAE|HD|STD|KIT)$/u.test(word)
      )
        return word;
      if (index && /^(DE|DEL|LA|EL|Y|PARA|CON|SIN)$/u.test(word))
        return word.toLowerCase();
      return title(word);
    })
    .join(" ");
}

function publicText(value: string, barcode: string) {
  if (!/^\d{8,14}$/.test(barcode)) return value;
  return clean(
    value.replace(new RegExp(`(?<!\\d)${barcode}(?!\\d)`, "g"), ""),
  ).replace(/^[ /,;-]+|[ /,;-]+$/g, "");
}

async function table(name: string, required: string[]) {
  const $ = load(await readFile(`legacy-data/${name}.html`, "utf8"));
  const rows = $("tr")
    .map((_, row) => [
      $(row)
        .children("td")
        .map((_, cell) => clean($(cell).text()))
        .get(),
    ])
    .get();
  const index = rows.findIndex((row) =>
    required.every((key) => row.includes(key)),
  );
  if (index < 0) throw new Error(`Cabecera inválida en ${name}`);
  return rows
    .slice(index + 1)
    .filter((row) => row.some(Boolean))
    .map((row) =>
      Object.fromEntries(
        rows[index].map((key, column) => [key, row[column] ?? ""]),
      ),
    );
}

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
  return value ? title(value) : "Sin categoría";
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
  const name = publicText(row.nombre, row.barcode ?? "");
  if (!name) {
    counts.sinNombre++;
    continue;
  }
  const normalized = {
    nombre: productName(name),
    categoria: category(row.categoria),
    marca: row.marca || "Sin marca",
    descripcion: publicText(row.descripcion, row.barcode ?? ""),
    unidad: row.unidad,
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

entries.sort(
  (a, b) =>
    compare(a.nombre, b.nombre) ||
    compare(JSON.stringify(a), JSON.stringify(b)),
);
const slugs = new Map<string, number>();
const catalog = entries.map((product) => {
  const name =
    fold(product.nombre)
      .replace(/[^a-z0-9]+/g, "-")
      .slice(0, 100)
      .replace(/^-|-$/g, "") || "repuesto";
  const identity = [
    product.nombre,
    product.categoria,
    product.marca,
    product.unidad,
  ];
  const hash = createHash("sha256")
    .update(JSON.stringify(identity))
    .digest("hex")
    .slice(0, 10);
  const base = `${name}-${hash}`;
  const occurrence = (slugs.get(base) ?? 0) + 1;
  slugs.set(base, occurrence);
  return {
    slug: occurrence === 1 ? base : `${base}-${occurrence}`,
    ...product,
  };
});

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

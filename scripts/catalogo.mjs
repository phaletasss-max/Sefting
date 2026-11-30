import { readFile, writeFile } from "node:fs/promises";
import { load } from "cheerio";

const args = process.argv.slice(2);
const source =
  args.find((arg) => !arg.startsWith("--")) ?? "legacy-data/Productos.html";
const publish = args.includes("--publicar");
const $ = load(await readFile(source, "utf8"));
const rows = $("tr")
  .map((_, row) => [
    $(row)
      .children("td")
      .map((_, cell) => $(cell).text().trim())
      .get(),
  ])
  .get();
const header = rows.findIndex(
  (row) => row.includes("nombre") && row.includes("categoria"),
);
if (header < 0) throw new Error("No se encontró la cabecera de Productos");
const columns = rows[header];
const cell = (row, name) => row[columns.indexOf(name)] ?? "";
const products = rows
  .slice(header + 1)
  .filter(
    (row) =>
      cell(row, "nombre") &&
      (!cell(row, "tipo") ||
        /^(producto|repuesto|bien)$/i.test(cell(row, "tipo"))) &&
      (!cell(row, "estado") ||
        /^(activo|activa|true|1)$/i.test(cell(row, "estado"))),
  )
  .map((row) => ({
    nombre: cell(row, "nombre"),
    categoria: cell(row, "categoria"),
    marca: cell(row, "marca"),
    modelo: cell(row, "modelo"),
    imagen: /^\/media\/[\w-]+\.(webp|avif|png|jpg|jpeg)$/i.test(
      cell(row, "imagenUrl"),
    )
      ? cell(row, "imagenUrl")
      : "",
  }));
const output = publish
  ? "src/content/catalogo.json"
  : "legacy-data/catalogo-revision.json";
await writeFile(output, JSON.stringify(products, null, 2) + "\n");
console.log(`${products.length} productos exportados a ${output}`);

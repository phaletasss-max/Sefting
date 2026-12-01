import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { load } from "cheerio";
import { categorias } from "./catalogo-categorias.ts";

export const clean = (value: string) => value.replace(/\s+/g, " ").trim();
export const fold = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
export const compare = (a: string, b: string) =>
  a.localeCompare(b, "es-PE") || (a < b ? -1 : Number(a > b));
const title = (value: string) =>
  value
    .toLocaleLowerCase("es-PE")
    .replace(/(^|\s)\p{L}/gu, (letter) => letter.toLocaleUpperCase("es-PE"));
export function productName(value: string) {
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

export async function table(name: string, required: string[]) {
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

export function category(value: string) {
  if (Object.hasOwn(categorias, value)) return categorias[value];
  return value ? title(value) : "Sin categoría";
}

export function normalizeCatalogRow(row: Record<string, string>) {
  return {
    nombre: productName(publicText(row.nombre, row.barcode ?? "")),
    categoria: category(row.categoria),
    marca: row.marca || "Sin marca",
    descripcion: publicText(row.descripcion, row.barcode ?? ""),
    unidad: row.unidad,
  };
}

export function withSlugs<
  T extends {
    public: {
      nombre: string;
      categoria: string;
      marca: string;
      unidad: string;
    };
  },
>(rows: T[], seen = new Map<string, number>()) {
  return rows
    .sort(
      (a, b) =>
        compare(a.public.nombre, b.public.nombre) ||
        compare(JSON.stringify(a.public), JSON.stringify(b.public)),
    )
    .map((row) => {
      const product = row.public;
      const name =
        fold(product.nombre)
          .replace(/[^a-z0-9]+/g, "-")
          .slice(0, 100)
          .replace(/^-|-$/g, "") || "repuesto";
      const hash = createHash("sha256")
        .update(
          JSON.stringify([
            product.nombre,
            product.categoria,
            product.marca,
            product.unidad,
          ]),
        )
        .digest("hex")
        .slice(0, 10);
      const base = `${name}-${hash}`;
      const occurrence = (seen.get(base) ?? 0) + 1;
      seen.set(base, occurrence);
      return {
        ...row,
        slug: occurrence === 1 ? base : `${base}-${occurrence}`,
      };
    });
}

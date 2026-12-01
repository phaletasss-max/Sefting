import { createClient } from "@supabase/supabase-js";
import { writeFile } from "node:fs/promises";
import {
  clean,
  normalizeCatalogRow,
  table,
  withSlugs,
} from "./legacy-catalog.ts";
import { companyContract } from "../src/lib/public-contract.ts";

const flags = process.argv.slice(2);
if (
  flags.some(
    (flag) => !["--dry-run", "--apply", "--allow-orphan-stock"].includes(flag),
  ) ||
  (flags.includes("--dry-run") && flags.includes("--apply"))
) {
  throw new Error("Usa --dry-run o --apply");
}
const apply = flags.includes("--apply");
const [source, inventory, config] = await Promise.all([
  table("Productos", [
    "id",
    "nombre",
    "categoria",
    "marca",
    "descripcion",
    "unidad",
    "tipo",
    "estado",
  ]),
  table("Stock", ["id", "productoId", "almacenId", "fisico"]),
  table("Config", ["valor", "descripcion"]),
]);
const raw = new Map(config.map((row) => [row[""], row.valor]));
const get = (field: string) => raw.get("empresa_" + field) ?? "";
const digits = get("whatsapp").replace(/\D/g, "");
const empresa = {
  legacy_id: "config-empresa",
  ...companyContract.parse({
    nombre: get("nombre"),
    nombre_comercial: get("nombre_comercial"),
    ruc: get("ruc"),
    direccion: get("direccion"),
    ciudad: get("ciudad"),
    telefono: get("telefono"),
    whatsapp: digits.length === 9 ? "51" + digits : digits,
    email: get("email"),
    rubro: get("rubro"),
    eslogan: clean(get("slogan")).replace(/^[“”"]|[“”"]$/g, ""),
  }),
};

const rejected: { hoja: string; orden: number; motivo: string }[] = [];
const ids = new Set<string>();
const number = (value: string | undefined) =>
  value ? Number(value.replace(",", ".")) : NaN;
const optional = (value: string | undefined) =>
  Number.isFinite(number(value)) ? number(value) : null;
const products = source.flatMap((row, index) => {
  if (!row.id || ids.has(row.id) || !row.tipo || !row.estado) {
    rejected.push({
      hoja: "Productos",
      orden: index + 1,
      motivo: "Identificador o clasificación inválidos",
    });
    return [];
  }
  ids.add(row.id);
  return [
    {
      legacy_id: row.id,
      ...normalizeCatalogRow(row),
      tipo: row.tipo,
      activo: row.estado === "activo",
      costo: optional(row.costo),
      precio_minorista: optional(row.precioMinorista),
      proveedor_legacy_id: row.proveedorId || null,
    },
  ];
});

const stockIds = new Set<string>();
const physical = new Map<string, number>();
const existencias = inventory.flatMap((row, index) => {
  const fisico = number(row.fisico);
  if (!ids.has(row.productoId)) {
    rejected.push({
      hoja: "Stock",
      orden: index + 1,
      motivo: "Producto ausente del export",
    });
    return [];
  }
  if (
    !row.id ||
    stockIds.has(row.id) ||
    !row.almacenId ||
    !Number.isFinite(fisico)
  ) {
    rejected.push({
      hoja: "Stock",
      orden: index + 1,
      motivo: "Identificador, relación o cantidad inválidos",
    });
    return [];
  }
  stockIds.add(row.id);
  physical.set(row.productoId, (physical.get(row.productoId) ?? 0) + fisico);
  return [
    {
      legacy_id: row.id,
      producto_legacy_id: row.productoId,
      almacen_legacy_id: row.almacenId,
      fisico,
    },
  ];
});
const eligible = products.filter(
  (row) => row.activo && row.tipo === "almacenable" && row.nombre,
);
const inStock = eligible.filter(
  (row) => (physical.get(row.legacy_id) ?? 0) > 0,
);
const outOfStock = eligible.filter(
  (row) => (physical.get(row.legacy_id) ?? 0) <= 0,
);
const seen = new Map<string, number>();
const projected = (rows: typeof eligible) =>
  withSlugs(
    rows.map((row) => ({
      id: row.legacy_id,
      public: {
        nombre: row.nombre,
        categoria: row.categoria,
        marca: row.marca,
        descripcion: row.descripcion,
        unidad: row.unidad,
        disponible: true,
      },
    })),
    seen,
  );
const slugs = new Map(
  [...projected(inStock), ...projected(outOfStock)].map((row) => [
    row.id,
    row.slug,
  ]),
);
const productos = products.map((row) => ({
  ...row,
  slug: slugs.get(row.legacy_id) ?? null,
}));
const report = {
  modo: apply ? "aplicar" : "simulación",
  empresa: 1,
  productos: productos.length,
  existencias: existencias.length,
  visibles: inStock.length,
  rechazadas: rejected,
};
await writeFile(
  "legacy-data/import-reporte.json",
  JSON.stringify(report, null, 2) + "\n",
);
console.log(
  `${report.modo}: 1 empresa, ${productos.length} productos, ${existencias.length} existencias, ${inStock.length} visibles, ${rejected.length} rechazadas. Reporte: legacy-data/import-reporte.json`,
);
if (apply) {
  const blocking = rejected.filter(
    (row) =>
      !flags.includes("--allow-orphan-stock") ||
      row.motivo !== "Producto ausente del export",
  );
  if (blocking.length || !productos.length || !existencias.length)
    throw new Error("Corrige el export antes de importar");
  try {
    process.loadEnvFile(".env.local");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key)
    throw new Error("Configura la URL y la clave de servicio de Sefting");
  const supabase = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const result = await supabase
    .rpc("importar_catalogo_legacy", {
      datos: { empresa, productos, existencias },
    })
    .abortSignal(AbortSignal.timeout(60_000));
  if (result.error)
    throw new Error(
      `Importación revertida o sin confirmación. Código: ${result.error.code || "red"}.`,
    );
  console.log("Importación confirmada");
}

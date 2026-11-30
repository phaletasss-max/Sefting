import type { Metadata } from "next";
import { readdir } from "node:fs/promises";
import { ProductImage } from "@/components/imagen-repuesto";
import { MOSTRAR_PRECIOS } from "@/content/site";
import Link from "next/link";
import data from "@/data/catalogo.public.json";
import { WhatsApp } from "@/components/whatsapp";

export const metadata: Metadata = {
  title: "Repuestos",
  description: "Busca autopartes por categoría y marca.",
  alternates: { canonical: "/repuestos" },
};
type Product = {
  nombre: string;
  categoria: string;
  marca: string;
  slug: string;
  descripcion: string;
  unidad: string;
  precioMinorista?: number;
};
const products: Product[] = data;
const fields = [
  ["categoria", "Categoría"],
  ["marca", "Marca"],
] as const;
const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
const pageSize = 12;
const options = fields.map(([key]) =>
  [...new Set(products.map((product) => product[key]))].sort((a, b) =>
    a.localeCompare(b, "es-PE"),
  ),
);
const peruSoles = new Intl.NumberFormat("es-PE", {
  style: "currency",
  currency: "PEN",
});

export default async function Catalog({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const value = (key: string) =>
    typeof params[key] === "string" ? params[key] : "";
  const query = value("q");
  const searchTerm = normalize(query.trim());
  const photos = new Set(
    await readdir("public/media/productos").catch((error) => {
      if (error.code === "ENOENT") return [];
      throw error;
    }),
  );
  const matched = products.filter(
    (product) =>
      fields.every(([key]) => !value(key) || product[key] === value(key)) &&
      normalize(
        [
          product.nombre,
          product.categoria,
          product.marca,
          product.descripcion,
        ].join(" "),
      ).includes(searchTerm),
  );
  const total = Math.max(1, Math.ceil(matched.length / pageSize));
  const requested = Number(value("pagina"));
  const page = Number.isSafeInteger(requested)
    ? Math.min(total, Math.max(1, requested))
    : 1;
  const pageLink = (number: number) => {
    const search = new URLSearchParams();
    for (const key of ["q", ...fields.map(([field]) => field)])
      if (value(key)) search.set(key, value(key));
    search.set("pagina", String(number));
    return `/repuestos?${search}`;
  };
  return (
    <section className="mx-auto max-w-7xl px-4 py-12 md:px-8">
      <h1 className="mb-7 text-4xl font-black md:text-6xl">Repuestos</h1>
      <form
        action="/repuestos"
        className="mb-8 grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        <label>
          Buscar
          <input
            name="q"
            defaultValue={query}
            placeholder="Nombre del repuesto"
          />
        </label>
        {fields.map(([key, label], index) => (
          <label key={key}>
            {label}
            <select name={key} defaultValue={value(key)}>
              <option value="">Todos</option>
              {options[index].map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </label>
        ))}
        <button className="btn">Filtrar</button>
      </form>
      {!matched.length && (
        <div className="rounded-xl bg-panel p-6">
          <p className="mb-4">
            {products.length
              ? "No hay resultados para esos filtros."
              : "El catálogo está en preparación."}
          </p>
          <WhatsApp message="Hola, quiero consultar por un repuesto.">
            Consultar repuestos
          </WhatsApp>
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {matched
          .slice((page - 1) * pageSize, page * pageSize)
          .map((product) => (
            <article
              key={product.slug}
              className="overflow-hidden rounded-xl border border-white/15 bg-panel"
            >
              <ProductImage
                slug={product.slug}
                name={product.nombre}
                category={product.categoria}
                hasPhoto={photos.has(product.slug + ".webp")}
              />
              <div className="space-y-3 p-5">
                <h2 className="text-lg font-bold">{product.nombre}</h2>
                <p>
                  {product.categoria} · {product.marca}
                </p>
                {product.descripcion && (
                  <p className="text-sm text-zinc-300">{product.descripcion}</p>
                )}
                {MOSTRAR_PRECIOS && product.precioMinorista !== undefined && (
                  <p>{peruSoles.format(product.precioMinorista)}</p>
                )}
                <WhatsApp
                  message={`Hola, quiero cotizar: ${product.nombre}. Marca: ${product.marca}.`}
                >
                  Cotizar por WhatsApp
                </WhatsApp>
              </div>
            </article>
          ))}
      </div>
      {total > 1 && (
        <nav
          aria-label="Páginas del catálogo"
          className="mt-7 flex items-center gap-4"
        >
          {page > 1 && <Link href={pageLink(page - 1)}>Anterior</Link>}
          <span>
            Página {page} de {total}
          </span>
          {page < total && <Link href={pageLink(page + 1)}>Siguiente</Link>}
        </nav>
      )}
    </section>
  );
}

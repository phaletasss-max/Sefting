import "server-only";
import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { z } from "zod";
import { site } from "@/content/site";
import fallback from "@/data/catalogo.public.json";
import {
  companyColumns,
  companyContract,
  productColumns,
  productContract,
  type PublicProduct,
} from "@/lib/public-contract";

function client(url: string) {
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!key) return null;
  return createClient(url, key, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}

const readCompany = unstable_cache(
  async (url: string) => {
    const supabase = client(url);
    if (!supabase) throw new Error("Supabase sin configurar");
    const result = await supabase
      .from("empresa_publica")
      .select(companyColumns)
      .abortSignal(AbortSignal.timeout(2500))
      .single();
    if (result.error) throw new Error("Lectura de empresa no disponible");
    return companyContract.parse(result.data);
  },
  ["sefting-empresa-publica"],
  { revalidate: 3600 },
);

const readCatalog = unstable_cache(
  async (url: string) => {
    const supabase = client(url);
    if (!supabase) throw new Error("Supabase sin configurar");
    const products: PublicProduct[] = [];
    const deadline = AbortSignal.timeout(3500);
    let cursor = "";
    while (!deadline.aborted) {
      const query = supabase
        .from("catalogo_publico")
        .select(productColumns)
        .order("slug")
        .limit(500)
        .abortSignal(deadline);
      const result = await (cursor ? query.gt("slug", cursor) : query);
      if (result.error) throw new Error("Lectura del catálogo no disponible");
      const batch = z.array(productContract).parse(result.data);
      if (!batch.length)
        return products.sort(
          (a, b) =>
            a.nombre.localeCompare(b.nombre, "es-PE") ||
            a.slug.localeCompare(b.slug, "es-PE"),
        );
      const last = batch.at(-1)!.slug;
      if (last === cursor)
        throw new Error("Paginación del catálogo no disponible");
      products.push(...batch);
      cursor = last;
    }
    throw new Error("Lectura del catálogo agotada");
  },
  ["sefting-catalogo-publico"],
  { revalidate: 3600 },
);

const publicUrl = () =>
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    ? process.env.NEXT_PUBLIC_SUPABASE_URL
    : undefined;

export const getCompany = cache(async () => {
  const url = publicUrl();
  if (!url) return site;
  try {
    const data = await readCompany(url);
    const postalCode = data.direccion.match(/\b\d{5}\b/)?.[0] ?? "";
    return {
      ...site,
      name: data.nombre,
      commercialName: data.nombre_comercial,
      ruc: data.ruc,
      address: data.direccion,
      street: data.direccion.split(",")[0].trim(),
      city: data.ciudad.replace(/,\s*Perú$/i, ""),
      whatsapp: data.whatsapp,
      phone: data.telefono,
      email: data.email,
      description: data.rubro,
      title: data.eslogan,
      postalCode,
      mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.direccion)}`,
    };
  } catch {
    return site;
  }
});

const localCatalog = z.array(productContract).parse(fallback);
export const getCatalog = cache(async () => {
  const url = publicUrl();
  if (!url) return localCatalog;
  try {
    return await readCatalog(url);
  } catch {
    return localCatalog;
  }
});

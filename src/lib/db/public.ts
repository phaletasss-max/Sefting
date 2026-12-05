import "server-only";
import { createClient } from "@supabase/supabase-js";
import { unstable_cache } from "next/cache";
import { cache } from "react";
import { site } from "@/content/site";
import { companyColumns, companyContract } from "@/lib/public-contract";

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
  // Configuración → Empresa renueva la etiqueta al guardar (updateTag("empresa")).
  { revalidate: 3600, tags: ["empresa"] },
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
      title: data.eslogan,
      postalCode,
      mapUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(data.direccion)}`,
    };
  } catch {
    return site;
  }
});

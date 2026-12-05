/**
 * Logo de la empresa para todos los PDF del panel.
 *
 * `prepararLogo({}, termico)` (la llamada de siempre) busca el logo en este orden:
 *   1. El que se pasa explícito en `opciones` (`logo`, `logoBase64` o `logoRuta`).
 *   2. El logo vigente cargado en Configuración → Empresa (vista `empresa_logo_publico`,
 *      PT-11.1). Se consulta con la clave pública de Supabase y se guarda en memoria
 *      unos segundos; solo se vuelve a bajar la imagen si cambió su sha256.
 *   3. `CPE_LOGO_BASE64` o `CPE_LOGO_RUTA` (variables de entorno, si existen).
 *   4. El archivo de respaldo `public/media/logo-sefting.webp`.
 * Si Supabase no responde o la migración aún no está aplicada, se pasa al siguiente:
 * ningún PDF deja de generarse por el logo. Este archivo no importa nada de Next para
 * que los tests (node --experimental-strip-types) lo usen tal cual.
 */
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const maxBytes = 4 * 1024 * 1024;

export type FuenteLogo = {
  logo?: Uint8Array;
  logoRuta?: string;
  logoBase64?: string;
};

function desdeBase64(base64: string) {
  const datos = base64
    .trim()
    .replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "")
    .replace(/\s/g, "");
  if (
    !datos ||
    datos.length > Math.ceil(maxBytes / 3) * 4 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(datos)
  )
    return null;
  return Buffer.from(datos, "base64");
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;
type Configurado = { sha256: string; bytes: Uint8Array };
let memoria: { url: string; leido: number; logo: Configurado | null } | null =
  null;
/** Segundos que se reutiliza el logo leído antes de volver a preguntar a la base. */
export const segundosMemoriaLogo = 15;

/**
 * Logo vigente de Configuración → Empresa, o null si no hay uno cargado (o la base no
 * responde). `url` y `clave` son los de Supabase; `fetchImpl` permite probarlo.
 */
export async function leerLogoConfigurado(
  url = process.env.NEXT_PUBLIC_SUPABASE_URL,
  clave = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
  fetchImpl: Fetch = fetch,
  ahora = Date.now(),
): Promise<Configurado | null> {
  if (!url?.trim() || !clave?.trim()) return null;
  if (
    memoria?.url === url &&
    ahora - memoria.leido < segundosMemoriaLogo * 1000
  )
    return memoria.logo;
  const headers: Record<string, string> = { apikey: clave };
  // Las claves nuevas (sb_publishable_…) no son JWT y no van como Bearer.
  if (!clave.startsWith("sb_")) headers.Authorization = `Bearer ${clave}`;
  const consulta = async (columnas: string) => {
    const r = await fetchImpl(
      `${url.replace(/\/+$/, "")}/rest/v1/empresa_logo_publico?select=${columnas}&limit=1`,
      { headers, cache: "no-store", signal: AbortSignal.timeout(2500) },
    );
    if (!r.ok) throw new Error("logo no disponible");
    return (await r.json()) as { sha256?: string; png_base64?: string }[];
  };
  try {
    const [fila] = await consulta("sha256");
    let logo: Configurado | null = null;
    if (fila?.sha256) {
      if (memoria?.url === url && memoria.logo?.sha256 === fila.sha256)
        logo = memoria.logo;
      else {
        const [completo] = await consulta("sha256,png_base64");
        const bytes = completo?.png_base64
          ? desdeBase64(completo.png_base64)
          : null;
        logo =
          bytes && completo.sha256 ? { sha256: completo.sha256, bytes } : null;
      }
    }
    memoria = { url, leido: ahora, logo };
    return logo;
  } catch {
    // Sin conexión o sin la migración: se usa el respaldo, sin guardar en memoria.
    return null;
  }
}

/** Vacía la memoria del logo (tras subir o retirar uno en Configuración). */
export function olvidarLogoConfigurado() {
  memoria = null;
}

async function leerLogo(opciones: FuenteLogo) {
  if (opciones.logo) return opciones.logo;
  if (opciones.logoBase64?.trim()) return desdeBase64(opciones.logoBase64);
  if (opciones.logoRuta?.trim()) return leerRuta(opciones.logoRuta.trim());
  const configurado = await leerLogoConfigurado();
  if (configurado) return configurado.bytes;
  const base64 = process.env.CPE_LOGO_BASE64?.trim();
  if (base64) return desdeBase64(base64);
  const ruta = process.env.CPE_LOGO_RUTA?.trim();
  if (ruta) return leerRuta(ruta);
  return readFile(join(process.cwd(), "public", "media", "logo-sefting.webp"));
}

async function leerRuta(ruta: string) {
  const info = await stat(ruta);
  return info.isFile() && info.size <= maxBytes ? readFile(ruta) : null;
}

export async function prepararLogo(opciones: FuenteLogo, termico: boolean) {
  try {
    const bytes = await leerLogo(opciones);
    if (!bytes?.byteLength || bytes.byteLength > maxBytes) return null;
    const imagen = sharp(bytes, { limitInputPixels: 8_000_000 }).autoOrient();
    return termico
      ? await imagen
          .flatten({ background: "#ffffff" })
          .resize({ width: 360, height: 360, fit: "inside" })
          .greyscale()
          .threshold(170)
          .png()
          .toBuffer()
      : await imagen
          .resize({
            width: 1200,
            height: 1200,
            fit: "inside",
            withoutEnlargement: true,
          })
          .png()
          .toBuffer();
  } catch {
    return null;
  }
}

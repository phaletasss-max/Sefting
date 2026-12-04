import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const maxBytes = 4 * 1024 * 1024;

export type FuenteLogo = {
  logo?: Uint8Array;
  logoRuta?: string;
  logoBase64?: string;
};

async function leerLogo(opciones: FuenteLogo) {
  if (opciones.logo) return opciones.logo;
  const base64 = (opciones.logoBase64 ?? process.env.CPE_LOGO_BASE64)?.trim();
  if (base64) {
    const datos = base64.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, "");
    if (
      datos.length > Math.ceil(maxBytes / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(datos)
    ) {
      return null;
    }
    return Buffer.from(datos, "base64");
  }
  const ruta = (opciones.logoRuta ?? process.env.CPE_LOGO_RUTA)?.trim();
  if (!ruta)
    return readFile(
      join(process.cwd(), "public", "media", "logo-sefting.webp"),
    );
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

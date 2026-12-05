import sharp from "sharp";
import { maxFotoBytes, maxLadoFoto, tiposFoto } from "./evidencias.ts";

export type ImagenProcesada =
  | { ok: true; datos: Buffer; ancho: number; alto: number }
  | { ok: false; error: string };

const formatosFoto = new Set(["jpeg", "png", "webp"]);

/**
 * Valida una foto por su contenido real (no por la extensión ni el tipo declarado), la endereza
 * según EXIF, la reduce a 1600 px y la guarda como JPG sin metadatos (se quitan GPS y cámara).
 */
export async function procesarFoto(
  bytes: Uint8Array,
  tipoDeclarado: string,
): Promise<ImagenProcesada> {
  if (!(tiposFoto as readonly string[]).includes(tipoDeclarado))
    return { ok: false, error: "Selecciona una imagen JPG, PNG o WebP." };
  if (bytes.byteLength <= 0 || bytes.byteLength > maxFotoBytes)
    return { ok: false, error: "La imagen debe pesar hasta 8 MB." };
  try {
    const imagen = sharp(bytes, { limitInputPixels: 60_000_000 });
    const meta = await imagen.metadata();
    if (
      !meta.format ||
      !formatosFoto.has(meta.format) ||
      !meta.width ||
      !meta.height
    )
      return {
        ok: false,
        error: "El archivo no es una imagen JPG, PNG o WebP.",
      };
    if (meta.width < 200 || meta.height < 200)
      return { ok: false, error: "La foto es demasiado pequeña." };
    const { data, info } = await imagen
      .rotate()
      .resize({
        width: maxLadoFoto,
        height: maxLadoFoto,
        fit: "inside",
        withoutEnlargement: true,
      })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 80, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    return { ok: true, datos: data, ancho: info.width, alto: info.height };
  } catch {
    return {
      ok: false,
      error: "El archivo no es una imagen JPG, PNG o WebP.",
    };
  }
}

/** Versión reducida de una foto guardada para imprimirla en el PDF (pdf-lib embebe JPG). */
export async function fotoParaPdf(bytes: Uint8Array) {
  return sharp(bytes)
    .resize({ width: 520, height: 520, fit: "inside" })
    .jpeg({ quality: 68 })
    .toBuffer();
}

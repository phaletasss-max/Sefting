/**
 * Datos de la empresa y logo (PT-11.1), sin dependencias de Next para probarlos con
 * PGlite. La pantalla está en `configuracion/empresa`; la base valida todo otra vez en
 * `actualizar_empresa_erp` y `registrar_logo_empresa_erp`.
 */
import sharp from "sharp";
import { z } from "zod";

export const camposEmpresa = [
  "nombre",
  "nombre_comercial",
  "ruc",
  "direccion",
  "ciudad",
  "telefono",
  "telefono_secundario",
  "whatsapp",
  "email",
  "rubro",
  "eslogan",
  "cuentas_bancarias",
] as const;
export type CampoEmpresa = (typeof camposEmpresa)[number];
export type ValoresEmpresa = Record<CampoEmpresa, string>;

/** Dígito verificador de SUNAT (igual que privado.ruc_valido). */
export function rucValido(ruc: string) {
  if (!/^(10|15|16|17|20)\d{9}$/.test(ruc)) return false;
  const pesos = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  const suma = pesos.reduce((s, p, i) => s + p * Number(ruc[i]), 0);
  return (11 - (suma % 11)) % 10 === Number(ruc[10]);
}

const linea = (min: number, max: number, mensaje: string) =>
  z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(min, mensaje).max(max, mensaje));
const telefono = /^\+?\d[\d ()-]{5,19}$/;

/** Validación del formulario; la base vuelve a validar todo. */
export const formularioEmpresa = z.object({
  nombre: linea(3, 200, "Escribe la razón social (3 a 200 caracteres)."),
  nombre_comercial: linea(
    2,
    120,
    "Escribe el nombre comercial (2 a 120 caracteres).",
  ),
  ruc: linea(11, 11, "Escribe el RUC de 11 dígitos.").refine(
    rucValido,
    "El RUC no es válido: revisa los 11 dígitos.",
  ),
  direccion: linea(5, 250, "Escribe la dirección fiscal (5 a 250 caracteres)."),
  ciudad: linea(2, 120, "Escribe la ciudad (2 a 120 caracteres)."),
  telefono: linea(6, 20, "Escribe el teléfono principal.").refine(
    (s) => telefono.test(s),
    "El teléfono solo lleva números, espacios, guiones o paréntesis.",
  ),
  telefono_secundario: linea(
    0,
    20,
    "El teléfono secundario tiene hasta 20 caracteres.",
  ).refine(
    (s) => s === "" || telefono.test(s),
    "El teléfono secundario solo lleva números, espacios, guiones o paréntesis.",
  ),
  whatsapp: linea(
    11,
    11,
    "Escribe el WhatsApp con 51 y los 9 dígitos del celular (ej. 51987654321).",
  ).refine(
    (s) => /^519\d{8}$/.test(s),
    "Escribe el WhatsApp con 51 y los 9 dígitos del celular (ej. 51987654321).",
  ),
  email: linea(6, 120, "Escribe el correo de la empresa.").pipe(
    z.email("Escribe un correo válido."),
  ),
  rubro: linea(2, 120, "Escribe el rubro (2 a 120 caracteres)."),
  eslogan: linea(
    2,
    160,
    "Escribe el eslogan que se muestra en la web (2 a 160 caracteres).",
  ),
  cuentas_bancarias: z
    .string()
    .transform((s) => s.trim())
    .pipe(
      z.string().max(600, "Las cuentas bancarias tienen hasta 600 caracteres."),
    ),
});

/** Lo que devuelve `empresa_erp()`. */
export const datosEmpresaErp = z
  .object({
    nombre: z.string(),
    nombre_comercial: z.string(),
    ruc: z.string(),
    direccion: z.string(),
    ciudad: z.string(),
    telefono: z.string(),
    telefono_secundario: z.string().nullable(),
    whatsapp: z.string(),
    email: z.string(),
    rubro: z.string(),
    eslogan: z.string(),
    cuentas_bancarias: z.string().nullable(),
    regimen_tributario: z.string().nullable(),
    actualizado: z.string().nullable(),
    logo: z
      .object({
        id: z.string(),
        ancho: z.number(),
        alto: z.number(),
        bytes: z.number(),
        subido: z.string(),
      })
      .nullable(),
  })
  .nullable();
export type DatosEmpresaErp = NonNullable<z.infer<typeof datosEmpresaErp>>;

export const maxBytesLogoSubido = 4 * 1024 * 1024;

/**
 * Convierte la imagen subida en un PNG de hasta 800 × 800 px y 1 MB, que es lo que
 * acepta `registrar_logo_empresa_erp`. Devuelve un mensaje si no se puede usar.
 */
export async function normalizarLogo(
  bytes: Uint8Array,
): Promise<{ ok: true; png: Buffer } | { ok: false; error: string }> {
  if (!bytes.byteLength) return { ok: false, error: "Elige una imagen." };
  if (bytes.byteLength > maxBytesLogoSubido)
    return { ok: false, error: "El logo debe pesar hasta 4 MB." };
  try {
    const imagen = sharp(bytes, { limitInputPixels: 25_000_000 }).autoOrient();
    const meta = await imagen.metadata();
    if (!meta.format || !["png", "jpeg", "webp"].includes(meta.format))
      return { ok: false, error: "Sube el logo en PNG, JPG o WEBP." };
    if ((meta.width ?? 0) < 16 || (meta.height ?? 0) < 16)
      return {
        ok: false,
        error: "El logo debe medir al menos 16 px por lado.",
      };
    const reducida = imagen.resize({
      width: 800,
      height: 800,
      fit: "inside",
      withoutEnlargement: true,
    });
    let png = await reducida.clone().png({ compressionLevel: 9 }).toBuffer();
    // Una foto puede pasar de 1 MB en PNG: se reduce a paleta antes de rechazarla.
    if (png.byteLength > 1024 * 1024)
      png = await reducida
        .png({ compressionLevel: 9, palette: true })
        .toBuffer();
    if (png.byteLength > 1024 * 1024)
      return {
        ok: false,
        error: "El logo queda en más de 1 MB: usa una imagen más simple.",
      };
    return { ok: true, png };
  } catch {
    return { ok: false, error: "No se pudo leer la imagen del logo." };
  }
}

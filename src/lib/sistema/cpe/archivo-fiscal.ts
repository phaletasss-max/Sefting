import { z } from "zod";

export const formatoFiscal = z.enum(["xml", "cdr", "pdf"]);
export const tipoFiscal = z.enum(["cpe", "nota"]);
export type FormatoFiscal = z.infer<typeof formatoFiscal>;
export type TipoFiscal = z.infer<typeof tipoFiscal>;
export const bucketFiscal = "archivo-fiscal";
export const maxArchivoFiscal = 8 * 1024 * 1024;

export function rutaFiscal(tipo: TipoFiscal, id: string, formato: FormatoFiscal) {
  return tipoFiscal.parse(tipo) + "/" + z.uuid().parse(id) + "/" + formatoFiscal.parse(formato);
}

// Solo orígenes HTTPS exactos configurados por el responsable. No acepta comodines,
// IP literales, credenciales, puertos especiales ni redirecciones. No envía el token PSE.
export function urlArchivoFiscal(valor: string, origenes: string | undefined) {
  try {
    const u = new URL(valor);
    if (u.protocol !== "https:" || u.username || u.password || u.port || u.hash ||
        !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/i.test(u.hostname) ||
        u.hostname.endsWith(".local") || u.hostname.endsWith(".internal")) return null;
    const permitidos = (origenes ?? "").split(",").map(x=>x.trim());
    return permitidos.includes(u.origin) ? u.href : null;
  } catch { return null; }
}

export function claseArchivoFiscal(bytes: Uint8Array, formato: FormatoFiscal) {
  if (!bytes.length || bytes.length > maxArchivoFiscal) return null;
  const prefijo = new TextDecoder().decode(bytes.subarray(0, 4096));
  if (formato === "pdf")
    return prefijo.startsWith("%PDF-") ? { extension: "pdf", mime: "application/pdf" } : null;
  if (formato === "cdr" && bytes.length >= 4 && bytes[0] === 80 && bytes[1] === 75 &&
      bytes[2] === 3 && bytes[3] === 4)
    return { extension: "zip", mime: "application/zip" };
  // No se interpreta el XML ni se descomprime ZIP en el servidor.
  if (formato !== "pdf" && /^\s*(?:<\?xml[^>]*\?>\s*)?<(?:[\w.-]+:)?(?:Invoice|CreditNote|ApplicationResponse)(?:\s|>)/.test(prefijo)) {
    const esCdr = /<(?:[\w.-]+:)?ApplicationResponse(?:\s|>)/.test(prefijo);
    if (esCdr === (formato === "cdr")) return { extension: "xml", mime: "application/xml" };
  }
  return null;
}

export async function recuperarArchivoFiscal(
  valor: string, formato: FormatoFiscal, origenes: string | undefined, transporte: typeof fetch = fetch,
): Promise<Uint8Array<ArrayBuffer>> {
  const url = urlArchivoFiscal(valor, origenes);
  if (!url) throw Error("Origen de archivos no autorizado.");
  const r = await transporte(url, {
    method: "GET", redirect: "error", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(12000),
  });
  if (!r.ok || !r.body || Number(r.headers.get("content-length") ?? 0) > maxArchivoFiscal)
    throw Error("No se pudo recuperar el archivo dentro del límite.");
  const lector = r.body.getReader();
  const partes: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      total += value.length;
      if (total > maxArchivoFiscal) {
        await lector.cancel();
        throw Error("Archivo demasiado grande.");
      }
      partes.push(value);
    }
  } finally { lector.releaseLock(); }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const parte of partes) { bytes.set(parte, offset); offset += parte.length; }
  if (!claseArchivoFiscal(bytes, formato)) throw Error("Formato fiscal no reconocido.");
  return bytes;
}

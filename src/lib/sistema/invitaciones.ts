import { createHash, randomBytes } from "node:crypto";

/**
 * PT-11.7: código de un solo uso del enlace para crear una cuenta. 32 bytes al azar (43
 * caracteres); en la base solo queda su huella SHA-256.
 */
export const codigoInvitacion = () => randomBytes(32).toString("base64url");
export const huellaInvitacion = (codigo: string) =>
  createHash("sha256").update(codigo).digest("hex");

/** Acepta el código solo o el enlace completo pegado. */
export function leerCodigoInvitacion(texto: string) {
  const codigo = texto.trim().split("/").at(-1) ?? "";
  return /^[A-Za-z0-9_-]{43}$/.test(codigo) ? codigo : null;
}

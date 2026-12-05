import "server-only";
import { randomUUID } from "node:crypto";
import type { requireAccess } from "./auth";
import { firmasDibujadas, rutaFirma, type Firmante } from "./evidencias";
import { procesarFirma } from "./evidencias-servidor";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/**
 * Valida las firmas dibujadas del formulario (campos firma_cliente y firma_taller), las sube
 * al bucket privado y devuelve sus rutas para registrarlas con el acta. La firma del cliente
 * exige saber quién firma (nombre y calidad del acta).
 */
export async function subirFirmasFormulario(
  client: Client,
  vehiculo: string,
  valores: Record<string, string | undefined>,
): Promise<
  | { ok: true; firmas: { firmante: Firmante; ruta: string }[] }
  | { ok: false; error: string }
> {
  const dibujadas = firmasDibujadas(valores);
  if (!dibujadas.ok) return dibujadas;
  if (
    dibujadas.firmas.some((f) => f.firmante === "cliente") &&
    !(valores.firmante_nombre ?? "").trim()
  )
    return {
      ok: false,
      error: "Indica el nombre y la calidad de quien firma por el cliente.",
    };
  const firmas: { firmante: Firmante; ruta: string }[] = [];
  for (const f of dibujadas.firmas) {
    const png = await procesarFirma(f.png);
    if (!png.ok) return png;
    const ruta = rutaFirma(vehiculo, randomUUID());
    const { error } = await client.storage
      .from("evidencias")
      .upload(ruta, png.datos, { contentType: "image/png", upsert: false });
    if (error)
      return {
        ok: false,
        error: "No se pudo guardar la firma. Inténtalo otra vez.",
      };
    firmas.push({ firmante: f.firmante, ruta });
  }
  return { ok: true, firmas };
}

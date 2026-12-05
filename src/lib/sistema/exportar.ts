/**
 * Exportar un listado a Excel (PT-13.2), sin dependencias de Next.
 *
 * Cada módulo tiene su ruta `exportar/route.ts` que repite la consulta del listado con los
 * mismos filtros de la URL (ver `demo-ruc.ts` → `rutaExportar`) y responde con
 * `respuestaXlsx`. Para un listado nuevo:
 *
 *   export async function GET(req: Request) {
 *     const { client, profile } = await requireAccess();       // mismos permisos que la página
 *     const f = filtrosListado(Object.fromEntries(new URL(req.url).searchParams));
 *     const { data, error } = await aplicarFiltros(client.from("…").select("…"), f, "fecha")
 *       .limit(limiteExportacion + 1);
 *     if (error) return errorExportacion();
 *     return respuestaXlsx("ventas", [{ nombre: "Ventas", filas: [encabezado, ...filas] }],
 *       (data?.length ?? 0) > limiteExportacion);
 *   }
 */
import { crearXlsx, type Celda, type Hoja } from "./xlsx.ts";

/** Filas máximas por exportación (Excel y la memoria del servidor lo soportan sin problema). */
export const limiteExportacion = 20_000;

/** Fecha y hora en Lima, legible en Excel (AAAA-MM-DD HH:MM). */
export function fechaLima(valor: string | null | undefined): string {
  if (!valor) return "";
  const d = new Date(valor);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - 5 * 3600_000)
    .toISOString()
    .slice(0, 16)
    .replace("T", " ");
}

/** Número para Excel (montos que llegan como texto desde numeric). */
export const numero = (valor: unknown): Celda =>
  valor === null || valor === undefined || valor === ""
    ? null
    : Number.isFinite(Number(valor))
      ? Number(valor)
      : String(valor);

/** Respuesta con el libro .xlsx. `recortado` agrega una nota si se llegó al límite. */
export function respuestaXlsx(
  nombre: string,
  hojas: Hoja[],
  recortado = false,
): Response {
  const libro = recortado
    ? hojas.map((h, i) =>
        i === 0
          ? {
              ...h,
              filas: [
                ...h.filas.slice(0, limiteExportacion + 1),
                [
                  `Se exportaron las primeras ${limiteExportacion} filas: filtra por fechas para ver el resto.`,
                ],
              ],
            }
          : h,
      )
    : hojas;
  const archivo = nombre.replace(/[^a-z0-9-]+/gi, "-").toLowerCase();
  return new Response(crearXlsx(libro), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="sefting-${archivo}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export const errorExportacion = () =>
  new Response("No se pudo preparar el Excel. Inténtalo de nuevo.", {
    status: 500,
  });

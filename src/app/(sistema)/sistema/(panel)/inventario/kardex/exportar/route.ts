import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  errorExportacion,
  fechaLima,
  limiteExportacion,
  numero,
  respuestaXlsx,
} from "@/lib/sistema/exportar";

/** Movimientos del kardex con la búsqueda y el almacén del listado. */
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (!["admin", "vendedor", "caja", "almacen"].includes(profile.rol))
    return new Response(null, { status: 404 });
  const p = new URL(req.url).searchParams;
  const q = z
    .string()
    .trim()
    .max(80)
    .catch("")
    .parse(p.get("q") ?? "");
  const almacen = z
    .string()
    .max(120)
    .catch("")
    .parse(p.get("almacen") ?? "");
  const { data, error } = await client.rpc("exportar_kardex_erp", {
    p_termino: q,
    p_almacen: almacen,
  });
  if (error) return errorExportacion();
  const filas = (
    (data ?? []) as {
      producto: string;
      unidad: string;
      almacen: string;
      variacion: number;
      tipo: string;
      referencia: string | null;
      registrado: string;
    }[]
  ).map((m) => [
    fechaLima(m.registrado),
    m.producto,
    m.unidad,
    m.almacen,
    m.tipo,
    numero(m.variacion),
    m.referencia ?? "",
  ]);
  return respuestaXlsx(
    "kardex",
    [
      {
        nombre: "Kardex",
        filas: [
          [
            "Fecha (Lima)",
            "Producto",
            "Unidad",
            "Almacén",
            "Tipo",
            "Variación",
            "Referencia",
          ],
          ...filas,
        ],
        anchos: [17, 44, 10, 18, 16, 12, 38],
      },
    ],
    filas.length > limiteExportacion,
  );
}

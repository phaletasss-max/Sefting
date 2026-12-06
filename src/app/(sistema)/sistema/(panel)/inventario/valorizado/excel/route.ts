import { requireAccess } from "@/lib/sistema/auth";
import {
  hojaInventario,
  leerInventario,
} from "@/lib/sistema/inventario-valorizado";
import { diaKardex, periodoKardex } from "@/lib/sistema/kardex";
import { crearXlsx } from "@/lib/sistema/xlsx";

export async function GET(req: Request) {
  const { client } = await requireAccess(true);
  const texto = new URL(req.url).searchParams.get("fecha") ?? undefined;
  const fecha = periodoKardex(undefined, texto).hasta;
  const { data, error } = await client.rpc("inventario_valorizado_erp", {
    p_fecha: fecha,
  });
  const filas = error ? null : leerInventario(data);
  if (!filas)
    return new Response(
      error?.code === "22023"
        ? error.message
        : "No se pudo consultar el inventario",
      { status: error?.code === "22023" ? 400 : 500 },
    );
  return new Response(crearXlsx([hojaInventario(filas, diaKardex(fecha))]), {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="inventario-valorizado-${fecha}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}

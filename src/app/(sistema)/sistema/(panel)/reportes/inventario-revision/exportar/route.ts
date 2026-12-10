import { requireAccess } from "@/lib/sistema/auth";
import { hojasInventarioRevision, mesInventario, registrosRevision } from "@/lib/sistema/registros-inventario";
import { crearXlsx } from "@/lib/sistema/xlsx";

export async function GET(req: Request) {
  const { client } = await requireAccess(true);
  const mes = new URL(req.url).searchParams.get("mes") ?? "";
  const desde = mesInventario(mes);
  if (!desde) return new Response("Elige un mes cerrado.", { status: 400 });
  const r = await client.rpc("registros_inventario_revision_erp", { p_mes: desde });
  const datos = registrosRevision.safeParse(r.data);
  if (r.error || !datos.success)
    return new Response(r.error?.code === "22023" ? r.error.message : "No se pudo consultar el registro de inventario.", { status: r.error?.code === "22023" ? 400 : 500 });
  return new Response(crearXlsx(hojasInventarioRevision(mes, datos.data)), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="inventario-revision-${mes}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}

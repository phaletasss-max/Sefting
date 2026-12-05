import { requireAccess } from "@/lib/sistema/auth";
import { periodoActualLima, periodoElegido } from "@/lib/sistema/regimen";
import {
  hojasRegistroCompras,
  hojasRegistroVentas,
  registroCompras,
  registroVentas,
} from "@/lib/sistema/registros-tributarios";
import { crearXlsx } from "@/lib/sistema/xlsx";

/** Descarga en Excel el Registro de Ventas o de Compras de un periodo (PT-32.4). */
export async function GET(request: Request) {
  const { client, profile } = await requireAccess();
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (profile.rol !== "admin" && profile.rol !== "caja")
    return new Response(null, { status: 404, headers });

  const parametros = new URL(request.url).searchParams;
  const tipo = parametros.get("tipo") === "compras" ? "compras" : "ventas";
  const periodo = periodoElegido(
    parametros.get("periodo") ?? undefined,
    periodoActualLima(),
  );
  const { data, error } = await client.rpc(
    tipo === "ventas" ? "registro_ventas_erp" : "registro_compras_erp",
    { p_periodo: periodo },
  );
  const hojas =
    tipo === "ventas"
      ? (() => {
          const r = registroVentas.safeParse(data);
          return r.success ? hojasRegistroVentas(r.data) : null;
        })()
      : (() => {
          const r = registroCompras.safeParse(data);
          return r.success ? hojasRegistroCompras(r.data) : null;
        })();
  if (error || !hojas)
    return new Response("No se pudo preparar el registro.", {
      status: 503,
      headers,
    });

  headers.set(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  headers.set(
    "Content-Disposition",
    `attachment; filename="sefting-registro-${tipo}-${periodo}.xlsx"`,
  );
  return new Response(crearXlsx(hojas), { headers });
}

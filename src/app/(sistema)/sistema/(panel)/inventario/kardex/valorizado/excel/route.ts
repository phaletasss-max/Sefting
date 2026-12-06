import { z } from "zod";
import { requireAccess } from "@/lib/sistema/auth";
import {
  diaKardex,
  hojaKardex,
  leerKardex,
  periodoKardex,
} from "@/lib/sistema/kardex";
import { crearXlsx } from "@/lib/sistema/xlsx";

export async function GET(req: Request) {
  const { client } = await requireAccess(true);
  const parametros = Object.fromEntries(new URL(req.url).searchParams);
  const filtro = z
    .object({
      producto: z.string().trim().min(1).max(250),
      almacen: z.string().min(1).max(150),
    })
    .safeParse(parametros);
  const periodo = periodoKardex(parametros.desde, parametros.hasta);
  if (!filtro.success || !periodo.valido)
    return new Response("Elige repuesto, almacén y un periodo válido", {
      status: 400,
    });
  const { producto, almacen } = filtro.data;
  const [kardex, repuesto] = await Promise.all([
    client.rpc("kardex_valorizado_erp", {
      p_producto: producto,
      p_almacen: almacen,
      p_desde: periodo.desde,
      p_hasta: periodo.hasta,
    }),
    client.rpc("buscar_stock_erp", { p_termino: producto }),
  ]);
  const filas = kardex.error ? null : leerKardex(kardex.data);
  if (!filas)
    return new Response(
      kardex.error?.code === "22023"
        ? kardex.error.message
        : "No se pudo consultar el kardex",
      { status: kardex.error?.code === "22023" ? 400 : 500 },
    );
  const nombre =
    ((repuesto.data ?? []) as { producto_id: string; nombre: string }[]).find(
      (fila) => fila.producto_id === producto,
    )?.nombre ?? producto;
  const bytes = crearXlsx([
    hojaKardex(filas, {
      producto: `${nombre} (${producto})`,
      almacen,
      desde: diaKardex(periodo.desde),
      hasta: diaKardex(periodo.hasta),
    }),
  ]);
  const archivo = `kardex-${producto}-${periodo.desde}-${periodo.hasta}`
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .slice(0, 120);
  return new Response(bytes, {
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${archivo}.xlsx"`,
      "Cache-Control": "private, no-store",
    },
  });
}

import { requireAccess } from "@/lib/sistema/auth";
import { aplicarFiltros, filtrosListado } from "@/lib/sistema/demo-ruc";
import {
  errorExportacion,
  fechaLima,
  limiteExportacion,
  numero,
  respuestaXlsx,
} from "@/lib/sistema/exportar";

/** Compras con el rango de fechas del listado (fecha de registro). */
export async function GET(req: Request) {
  const { client } = await requireAccess(true);
  const f = filtrosListado(Object.fromEntries(new URL(req.url).searchParams));
  const { data, error } = await aplicarFiltros(
    client
      .from("compras_erp")
      .select("numero,proveedor_nombre,total,creada_en,recibida_en,anulada"),
    f,
    "creada_en",
    false,
  )
    .order("creada_en", { ascending: false })
    .order("numero", { ascending: false })
    .limit(limiteExportacion + 1);
  if (error) return errorExportacion();
  const filas = (data ?? []).map((c) => [
    c.numero,
    fechaLima(c.creada_en),
    c.proveedor_nombre,
    numero(c.total),
    fechaLima(c.recibida_en),
    c.anulada ? "Anulada" : c.recibida_en ? "Recibida" : "Pendiente",
  ]);
  return respuestaXlsx(
    "compras",
    [
      {
        nombre: "Compras",
        filas: [
          ["N.°", "Registrada", "Proveedor", "Total", "Recibida", "Estado"],
          ...filas,
        ],
        anchos: [8, 17, 40, 12, 17, 12],
      },
    ],
    filas.length > limiteExportacion,
  );
}

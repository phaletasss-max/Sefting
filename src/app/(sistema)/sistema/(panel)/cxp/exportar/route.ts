import { requireAccess } from "@/lib/sistema/auth";
import {
  errorExportacion,
  fechaLima,
  limiteExportacion,
  numero,
  respuestaXlsx,
} from "@/lib/sistema/exportar";

/** Cuentas por pagar con el filtro del listado (pendientes o todas). */
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (!["admin", "caja"].includes(profile.rol))
    return new Response(null, { status: 404 });
  const estado =
    new URL(req.url).searchParams.get("estado") === "todas"
      ? "todas"
      : "pendientes";
  const consulta = client
    .from("resumen_cxp_erp")
    .select(
      "numero,proveedor_nombre,referencia_proveedor,total,pagado,saldo,vence,recibida_en",
    );
  const { data, error } = await (
    estado === "pendientes" ? consulta.gt("saldo", 0) : consulta
  )
    .order("vence", { nullsFirst: false })
    .order("recibida_en", { ascending: false })
    .order("numero", { ascending: false })
    .limit(limiteExportacion + 1);
  if (error) return errorExportacion();
  const filas = (data ?? []).map((c) => [
    c.numero,
    c.proveedor_nombre,
    c.referencia_proveedor ?? "",
    fechaLima(c.recibida_en),
    c.vence ?? "",
    numero(c.total),
    numero(c.pagado),
    numero(c.saldo),
  ]);
  return respuestaXlsx(
    `cuentas-por-pagar-${estado}`,
    [
      {
        nombre: "Cuentas por pagar",
        filas: [
          [
            "Compra",
            "Proveedor",
            "Documento del proveedor",
            "Recibida",
            "Vence",
            "Total",
            "Pagado",
            "Saldo",
          ],
          ...filas,
        ],
        anchos: [8, 40, 22, 17, 12, 12, 12, 12],
      },
    ],
    filas.length > limiteExportacion,
  );
}

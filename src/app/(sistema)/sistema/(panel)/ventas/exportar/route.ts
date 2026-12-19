import { requireAccess } from "@/lib/sistema/auth";
import {
  aplicarFiltrosVentas,
  comprobantesVenta,
  filtrosVentas,
} from "@/lib/sistema/ventas-filtros";
import {
  errorExportacion,
  fechaLima,
  limiteExportacion,
  numero,
  respuestaXlsx,
} from "@/lib/sistema/exportar";
import { numeroVenta, rolesVentas } from "@/lib/sistema/ventas";

/** Ventas con los mismos filtros del listado. */
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (!rolesVentas.includes(profile.rol))
    return new Response(null, { status: 404 });
  const f = filtrosVentas(Object.fromEntries(new URL(req.url).searchParams));
  const { data, error } = await aplicarFiltrosVentas(
    client
      .from("ventas_demo_ruc_erp")
      .select(
        "numero,cliente,documento,placa,registrada,subtotal,igv,total,saldo,anulada,situacion,ajuste_parcial,total_neto",
      ),
    f,
  )
    .order("registrada", { ascending: false })
    .order("numero", { ascending: false })
    .limit(limiteExportacion + 1);
  if (error) return errorExportacion();
  const filas = (data ?? []).map((v) => [
    numeroVenta(v.numero),
    fechaLima(v.registrada),
    v.cliente,
    v.documento ?? "",
    v.placa ?? "Mostrador",
    numero(v.subtotal),
    numero(v.igv),
    numero(v.total),
    numero(v.ajuste_parcial),
    numero(v.total_neto),
    numero(v.saldo),
    v.anulada ? "Anulada" : "Vigente",
    comprobantesVenta[v.situacion as keyof typeof comprobantesVenta],
  ]);
  return respuestaXlsx(
    `ventas-${f.vista}`,
    [
      {
        nombre: f.vista === "ruc" ? "Declaración" : "General",
        filas: [
          [
            "Venta",
            "Fecha (Lima)",
            "Cliente",
            "Documento",
            "Placa",
            "Subtotal",
            "IGV",
            "Total original",
            "Ajuste devolución parcial",
            "Total neto",
            "Saldo",
            "Estado",
            "Comprobante",
          ],
          ...filas,
        ],
        anchos: [12, 17, 36, 14, 12, 12, 12, 14, 24, 14, 12, 10, 24],
      },
    ],
    filas.length > limiteExportacion,
  );
}

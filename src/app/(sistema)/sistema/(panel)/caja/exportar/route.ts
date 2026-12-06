import { requireAccess } from "@/lib/sistema/auth";
import { filtrosCaja } from "@/lib/sistema/caja-control";
import {
  errorExportacion,
  fechaLima,
  limiteExportacion,
  numero,
  respuestaXlsx,
} from "@/lib/sistema/exportar";
import { rolesCaja } from "../datos";

/** Turnos de caja con los filtros del listado (operador, estado, diferencia y fechas). */
export async function GET(req: Request) {
  const { client, profile } = await requireAccess();
  if (!rolesCaja.includes(profile.rol))
    return new Response(null, { status: 404 });
  const f = filtrosCaja(Object.fromEntries(new URL(req.url).searchParams));
  if (f.rangoInvalido)
    return new Response("La fecha «desde» es posterior a «hasta».", {
      status: 400,
    });
  let consulta = client
    .from("resumen_turnos_caja")
    .select(
      "operador,abierta,cerrada,apertura,cobros_efectivo,cobros_otros_medios,cantidad_cobros,ingresos_efectivo,retiros_efectivo,efectivo_esperado,efectivo_contado,diferencia,cobros_tarjeta,cobros_transferencia,cobros_yape,cobros_plin,cobros_billetera",
    );
  if (f.buscar) consulta = consulta.ilike("operador", "%" + f.buscar + "%");
  if (f.estado === "abierto") consulta = consulta.is("cerrada", null);
  if (f.estado === "cerrado") consulta = consulta.not("cerrada", "is", null);
  if (f.diferencia === "faltante") consulta = consulta.lt("diferencia", 0);
  if (f.diferencia === "sobrante") consulta = consulta.gt("diferencia", 0);
  if (f.diferencia === "cuadrado") consulta = consulta.eq("diferencia", 0);
  if (f.desde) consulta = consulta.gte("abierta", f.desde + "T00:00:00-05:00");
  if (f.hasta)
    consulta = consulta.lt("abierta", f.hastaExclusiva + "T00:00:00-05:00");
  const { data, error } = await consulta
    .order("abierta", { ascending: f.orden === "asc" })
    .order("id")
    .limit(limiteExportacion + 1);
  if (error) return errorExportacion();
  const filas = (data ?? []).map((t) => [
    t.operador ?? "",
    fechaLima(t.abierta),
    fechaLima(t.cerrada),
    numero(t.apertura),
    numero(t.cobros_efectivo),
    numero(t.cobros_otros_medios),
    numero(t.cantidad_cobros),
    numero(t.ingresos_efectivo),
    numero(t.retiros_efectivo),
    numero(t.efectivo_esperado),
    numero(t.efectivo_contado),
    numero(t.diferencia),
    numero(t.cobros_tarjeta),
    numero(t.cobros_transferencia),
    numero(t.cobros_yape),
    numero(t.cobros_plin),
    numero(t.cobros_billetera),
  ]);
  return respuestaXlsx(
    "caja",
    [
      {
        nombre: "Turnos de caja",
        filas: [
          [
            "Operador",
            "Apertura (Lima)",
            "Cierre (Lima)",
            "Fondo inicial",
            "Cobros en efectivo",
            "Cobros otros medios",
            "N.° de cobros",
            "Ingresos de efectivo",
            "Retiros de efectivo",
            "Efectivo esperado",
            "Efectivo contado",
            "Diferencia",
            "Tarjeta",
            "Transferencia",
            "Yape",
            "Plin",
            "Billetera (anterior)",
          ],
          ...filas,
        ],
        anchos: [
          28, 17, 17, 12, 14, 14, 10, 14, 14, 14, 14, 12, 12, 13, 12, 12, 14,
        ],
      },
    ],
    filas.length > limiteExportacion,
  );
}

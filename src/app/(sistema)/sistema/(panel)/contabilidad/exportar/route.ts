import { requireAccess } from "@/lib/sistema/auth";
import {
  balanceComprobacion,
  estadosFinancieros,
  hojasContables,
  libroDiario,
} from "@/lib/sistema/contabilidad";
import { errorExportacion, respuestaXlsx } from "@/lib/sistema/exportar";
import { periodo as periodoValido } from "@/lib/sistema/regimen";
import {
  hojasRegistroCompras,
  hojasRegistroVentas,
  registroCompras,
  registroVentas,
} from "@/lib/sistema/registros-tributarios";

/** Paquete del mes para el contador: estados, libros y registros en un solo Excel. */
export async function GET(request: Request) {
  const { client } = await requireAccess(true);
  const p = periodoValido.safeParse(
    new URL(request.url).searchParams.get("periodo"),
  );
  if (!p.success) return new Response("Periodo inválido.", { status: 400 });
  const rango = { p_desde: p.data, p_hasta: p.data };
  const mes = { p_periodo: p.data };
  const [d, b, e, v, c] = await Promise.all([
    client.rpc("libro_diario_erp", rango),
    client.rpc("balance_comprobacion_erp", rango),
    client.rpc("estados_financieros_erp", mes),
    client.rpc("registro_ventas_erp", mes),
    client.rpc("registro_compras_erp", mes),
  ]);
  const diario = libroDiario.safeParse(d.data);
  const balance = balanceComprobacion.safeParse(b.data);
  const estados = estadosFinancieros.safeParse(e.data);
  const ventas = registroVentas.safeParse(v.data);
  const compras = registroCompras.safeParse(c.data);
  // Un paquete incompleto confundiría: o salen todas las hojas o ninguna.
  if (
    !diario.success ||
    !balance.success ||
    !estados.success ||
    !ventas.success ||
    !compras.success
  )
    return errorExportacion();
  return respuestaXlsx(`contabilidad-${p.data}`, [
    ...hojasContables(diario.data, balance.data, estados.data),
    ...hojasRegistroVentas(ventas.data),
    ...hojasRegistroCompras(compras.data),
  ]);
}

import "server-only";
import type { requireAccess } from "./auth";
import { respuestaCxc, reporteCuadra, type FiltrosCxc } from "./cxc";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

export async function consultarCxc(
  client: Client,
  f: FiltrosCxc,
  pagina = { limite: 25, desde: (f.pagina - 1) * 25 },
) {
  const { data, error } = await client.rpc("cuentas_por_cobrar_erp", {
    p_vista: f.vista,
    p_corte: f.corte || null,
    p_buscar: f.buscar,
    p_tramo: f.tramo,
    p_limite: pagina.limite,
    p_desde: pagina.desde,
  });
  if (error)
    return {
      estado: "error" as const,
      mensaje:
        error.code === "22023" ? `${error.message}.` : "No se pudo consultar.",
    };
  const r = respuestaCxc.safeParse(data);
  if (!r.success || !reporteCuadra(r.data))
    return {
      estado: "error" as const,
      mensaje: "No se pudo verificar el reporte. Intenta actualizar.",
    };
  return { estado: "ok" as const, reporte: r.data };
}

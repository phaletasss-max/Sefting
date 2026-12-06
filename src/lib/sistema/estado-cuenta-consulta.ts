import "server-only";
import type { requireAccess } from "./auth";
import { construirCuenta } from "./estado-cuenta";
import { filtrosListado } from "./demo-ruc";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/** Rango de fechas del estado de cuenta (Lima); vacío = todo el historial. */
export function filtrosCuenta(
  params: Record<string, string | string[] | undefined>,
) {
  const { desde, hasta } = filtrosListado(params);
  return { desde, hasta };
}

export async function consultarCuenta(
  client: Client,
  id: string,
  f: { desde: string; hasta: string } = { desde: "", hasta: "" },
) {
  const { data, error } = await client.rpc("estado_cuenta_cliente", {
    p_cliente: id,
    p_desde: f.desde || null,
    p_hasta: f.hasta || null,
  });
  if (error)
    return {
      estado:
        error.code === "22023" && /no encontrado/i.test(error.message)
          ? ("no_existe" as const)
          : ("error" as const),
    };
  const cuenta = construirCuenta(data);
  if (!cuenta) return { estado: "error" as const };
  return { estado: "ok" as const, cliente: cuenta.cliente, cuenta };
}

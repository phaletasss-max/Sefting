import "server-only";
import { getCompany } from "@/lib/db/public";
import type { requireAccess } from "./auth";
import { prepararLogo } from "./documentos-venta/logo";
import { consultarCuenta } from "./estado-cuenta-consulta";
import { renderEstadoCuenta } from "./estado-cuenta-pdf";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/** PDF del estado de cuenta: el mismo para la descarga y para el correo. */
export async function generarPdfEstadoCuenta(
  client: Client,
  id: string,
  filtros: { desde: string; hasta: string },
) {
  const r = await consultarCuenta(client, id, filtros);
  if (r.estado !== "ok")
    return {
      ok: false as const,
      status: r.estado === "no_existe" ? 404 : 409,
      mensaje: "Estado de cuenta no disponible",
    };
  const empresa = await getCompany(),
    logo = await prepararLogo({}, false);
  if (!logo || !empresa.name || !/^\d{11}$/.test(empresa.ruc))
    return {
      ok: false as const,
      status: 409,
      mensaje: "Configura razón social, RUC y logo",
    };
  return {
    ok: true as const,
    cliente: r.cliente.nombre,
    empresa: empresa.name,
    pdf: await renderEstadoCuenta(
      r.cuenta,
      r.cliente,
      { nombre: empresa.name, ruc: empresa.ruc },
      logo,
      new Date().toISOString(),
    ),
  };
}

/**
 * Empresa para pantallas y PDF del panel (PT-11.1).
 *
 * - Datos públicos (razón social, RUC, dirección, teléfono): `getCompany()` de
 *   `@/lib/db/public`, como siempre; al guardar en Configuración se renueva su caché.
 * - Logo: `prepararLogo({}, termico)` ya toma el logo cargado en Configuración (ver
 *   `documentos-venta/logo.ts`); no hace falta pasarle nada.
 * - Datos internos (cuentas bancarias para cotizaciones, segundo teléfono): `empresaErp()`.
 */
import "server-only";
import type { requireAccess } from "./auth";
import { datosEmpresaErp, type DatosEmpresaErp } from "./empresa-datos";

type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/** Datos completos de la empresa, o null si aún no se registran o la migración falta. */
export async function empresaErp(
  client: Client,
): Promise<DatosEmpresaErp | null> {
  const { data, error } = await client.rpc("empresa_erp");
  const parsed = datosEmpresaErp.safeParse(data);
  return !error && parsed.success ? parsed.data : null;
}

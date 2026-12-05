/** PT-18.4 · Registro de errores del servidor (ver src/lib/sistema/registro-errores.ts). */
import { registrarErrorServidor } from "./lib/sistema/registro-errores";

export async function onRequestError(
  error: unknown,
  solicitud: { path: string; method: string },
  contexto: { routerKind: string; routePath: string; routeType: string },
) {
  console.error(registrarErrorServidor(error, solicitud, contexto));
}

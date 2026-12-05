/**
 * PT-18.4 · Registro de errores del servidor.
 *
 * Next.js llama a `onRequestError` con cada error no controlado de páginas, rutas y server
 * actions. Se escribe una línea JSON con prefijo `[sefting-error]` en la salida de errores,
 * que Vercel guarda en Logs/Observability: ahí se configura la alerta al responsable
 * (procedimiento en docs/manual/operacion.md). No se registran cuerpos, cookies, encabezados
 * ni la consulta de la URL, para no dejar datos de clientes en los registros.
 */
export function registrarErrorServidor(
  error: unknown,
  solicitud: { path: string; method: string },
  contexto: { routerKind: string; routePath: string; routeType: string },
): string {
  const e = error as { name?: unknown; message?: unknown; digest?: unknown };
  const linea = JSON.stringify({
    nivel: "error",
    ruta: contexto.routePath,
    tipo: contexto.routeType,
    metodo: solicitud.method,
    camino: solicitud.path.split("?")[0],
    nombre: typeof e?.name === "string" ? e.name : "Error",
    mensaje:
      typeof e?.message === "string" ? e.message.slice(0, 300) : String(error),
    digest: typeof e?.digest === "string" ? e.digest : undefined,
  });
  return "[sefting-error] " + linea;
}

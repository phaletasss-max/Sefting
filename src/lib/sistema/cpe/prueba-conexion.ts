/**
 * PT-11.6: «Probar conexión» consulta al proveedor un comprobante (operación de solo lectura,
 * no emite nada) y traduce la respuesta a lo que hay que revisar: la URL, el token o el
 * proveedor. Solo cuenta como conexión correcta una respuesta 2xx en JSON o un error con el
 * formato del proveedor (`errors` o `codigo`) que no sea de acceso, de cuenta ni de ruta: así
 * se confirma que la URL y el token llegan al proveedor aunque ese comprobante no exista.
 */
export type ResultadoPrueba = { ok: boolean; mensaje: string };

const ACCESO = /token|autentic|autoriz|credencial|unauthori|forbidden/i;
const CUENTA = /suspend|bloquead|inhabilit|deshabilit/i;
const RUTA = /\bruta\b|\burl\b/i;

export function diagnosticoConexion(
  status: number,
  body: Record<string, unknown>,
): ResultadoPrueba {
  const texto = [body.errors, body.error, body.sunat_description]
    .find((v): v is string => typeof v === "string" && v.trim() !== "")
    ?.trim()
    .slice(0, 300);
  const detalle = texto ? ` Detalle: ${texto.replace(/[.\s]+$/, "")}.` : "";
  const error = status >= 400 && texto !== undefined;
  if (status === 0)
    return {
      ok: false,
      mensaje:
        "No hubo respuesta de la URL configurada (red, dirección, redirección o tiempo agotado). Revisa CPE_API_URL.",
    };
  if (status === 401 || status === 403 || (error && ACCESO.test(texto)))
    return {
      ok: false,
      mensaje: `El proveedor rechazó el acceso (HTTP ${status}).${detalle} Revisa CPE_API_TOKEN y que corresponda a esa URL.`,
    };
  if (error && CUENTA.test(texto))
    return {
      ok: false,
      mensaje: `El proveedor respondió, pero la cuenta no está habilitada (HTTP ${status}).${detalle} Revísalo con el proveedor.`,
    };
  if (status === 404 || (error && RUTA.test(texto)))
    return {
      ok: false,
      mensaje: `La URL no corresponde a la API del proveedor (HTTP ${status}).${detalle} Revisa CPE_API_URL.`,
    };
  if (status >= 500)
    return {
      ok: false,
      mensaje: `El proveedor no respondió como una API (HTTP ${status}).${detalle} Revisa CPE_API_URL o intenta más tarde.`,
    };
  if (status >= 400 && typeof body.errors !== "string" && body.codigo == null)
    return {
      ok: false,
      mensaje: `La URL respondió, pero no como la API del proveedor (HTTP ${status}).${detalle} Revisa CPE_API_URL.`,
    };
  return {
    ok: true,
    mensaje: `Conexión correcta: el proveedor respondió con la URL y el token configurados (HTTP ${status}).${texto ? ` Su respuesta a la consulta de prueba: «${texto}».` : ""}`,
  };
}

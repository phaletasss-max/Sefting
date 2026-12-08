import assert from "node:assert/strict";
import { test } from "node:test";
import { leerConfigCpe } from "../src/lib/sistema/cpe/config.ts";
import {
  llamarProveedor,
  payloadConsulta,
} from "../src/lib/sistema/cpe/pse.ts";
import { diagnosticoConexion } from "../src/lib/sistema/cpe/prueba-conexion.ts";

// Configuración ficticia: la URL y el token no existen.
const estado = leerConfigCpe({
  CPE_PROVEEDOR: "pse",
  CPE_AMBIENTE: "pruebas",
  CPE_API_URL: "https://proveedor.invalid/api/v1/ruta-ficticia",
  CPE_API_TOKEN: "token-ficticio-12345",
  CPE_ESTABLECIMIENTO: "0000",
  SUPABASE_SERVICE_ROLE_KEY: "clave-ficticia",
});

/** Transporte simulado: responde lo indicado y guarda lo que se envió. */
function transporte(status: number, cuerpo: string | null) {
  const enviados: { url: string; init: RequestInit }[] = [];
  const fetchFalso = (async (url: string | URL, init?: RequestInit) => {
    enviados.push({ url: String(url), init: init ?? {} });
    if (cuerpo === null) throw new TypeError("fetch failed");
    return new Response(cuerpo, { status });
  }) as typeof fetch;
  return { fetchFalso, enviados };
}

async function probar(status: number, cuerpo: string | null) {
  assert.ok(estado.listo);
  const { fetchFalso, enviados } = transporte(status, cuerpo);
  const http = await llamarProveedor(
    estado.config,
    payloadConsulta({
      id: "",
      tipo: "boleta",
      serie: estado.config.series.boleta,
      numero: 1,
      fecha_emision: "",
    }),
    fetchFalso,
  );
  return { resultado: diagnosticoConexion(http.status, http.body), enviados };
}

test("PT-11.6: probar la conexión solo consulta y no emite", async () => {
  const { enviados } = await probar(
    200,
    JSON.stringify({ errors: "El documento no existe", codigo: 24 }),
  );
  assert.equal(enviados.length, 1);
  assert.equal(
    enviados[0].url,
    "https://proveedor.invalid/api/v1/ruta-ficticia",
  );
  assert.deepEqual(JSON.parse(String(enviados[0].init.body)), {
    operacion: "consultar_comprobante",
    tipo_de_comprobante: 2,
    serie: "B001",
    numero: 1,
  });
  assert.equal(
    new Headers(enviados[0].init.headers).get("authorization"),
    'Token token="token-ficticio-12345"',
  );
});

test("PT-11.6: el resultado dice si revisar la URL, el token o el proveedor", async () => {
  const casos: [number, string | null, boolean, RegExp][] = [
    [
      200,
      JSON.stringify({ errors: "El documento no existe" }),
      true,
      /respondió con la URL y el token.*no existe/,
    ],
    [
      400,
      JSON.stringify({ errors: "El documento no existe", codigo: 24 }),
      true,
      /HTTP 400/,
    ],
    [
      401,
      JSON.stringify({ errors: "Acceso no autorizado" }),
      false,
      /rechazó el acceso.*CPE_API_TOKEN/,
    ],
    [
      400,
      JSON.stringify({ errors: "Token incorrecto" }),
      false,
      /CPE_API_TOKEN/,
    ],
    [404, "<html>No encontrado</html>", false, /HTTP 404.*CPE_API_URL/],
    [
      400,
      JSON.stringify({
        errors:
          "La ruta o URL que estás usando para emitir tu comprobante no es correcta",
        codigo: 11,
      }),
      false,
      /no corresponde a la API.*ruta o URL.*CPE_API_URL/,
    ],
    [
      400,
      JSON.stringify({ errors: "Su cuenta ha sido suspendida", codigo: 50 }),
      false,
      /cuenta no está habilitada.*suspendida/,
    ],
    // Una URL equivocada que responde 4xx sin el formato del proveedor no es «conexión correcta».
    [
      405,
      "<html>Method Not Allowed</html>",
      false,
      /no como la API del proveedor.*CPE_API_URL/,
    ],
    [
      400,
      JSON.stringify({ error: "Bad request" }),
      false,
      /no como la API del proveedor/,
    ],
    [200, "<html>Portal</html>", false, /no respondió como una API/],
    [
      503,
      JSON.stringify({ error: "Mantenimiento" }),
      false,
      /HTTP 503.*Mantenimiento/,
    ],
    [0, null, false, /No hubo respuesta.*CPE_API_URL/],
  ];
  for (const [status, cuerpo, ok, mensaje] of casos) {
    const { resultado } = await probar(status, cuerpo);
    assert.equal(resultado.ok, ok, `${status} ${cuerpo}`);
    assert.match(resultado.mensaje, mensaje, `${status} ${cuerpo}`);
    assert.doesNotMatch(resultado.mensaje, /token-ficticio/);
  }
});

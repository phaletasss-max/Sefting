import assert from "node:assert/strict";
import test from "node:test";
import {
  conectarCorreo,
  configCorreo,
  enviarPdfCotizacion,
} from "../src/lib/sistema/correo-cotizacion.ts";
import { mensajeMime, uuidDeGmail } from "../src/lib/sistema/gmail.ts";

const env = {
  SEFTING_CORREO_HABILITADO: "1",
  SEFTING_CORREO_MODO: "gmail",
  SEFTING_CORREO_FROM: "taller@example.test",
  SEFTING_CORREO_COPIA: "archivo@example.test",
  GMAIL_CLIENT_ID: "1234567890-ficticio.apps.googleusercontent.com",
  GMAIL_CLIENT_SECRET: "secreto-ficticio",
  GMAIL_REFRESH_TOKEN: "1//permiso-ficticio-de-prueba",
};
const id = "00000000-0000-4000-8000-000000003401";
const datos = {
  id,
  to: "cliente@example.test",
  codigo: "COT-000001",
  version: 2,
  text: "Cotización adjunta para el camión",
  pdf: new TextEncoder().encode("%PDF-1.7 ficticio " + "x".repeat(200)),
};

test("Gmail: exige todas las credenciales", () => {
  assert.equal(configCorreo(env)?.modo, "gmail");
  for (const falta of [
    "GMAIL_CLIENT_ID",
    "GMAIL_CLIENT_SECRET",
    "GMAIL_REFRESH_TOKEN",
  ])
    assert.equal(configCorreo({ ...env, [falta]: "" }), null, falta);
});

test("Gmail: conecta, envía el PDF y guarda el código del mensaje", async () => {
  const urls: string[] = [];
  const falso: typeof fetch = async (url, init) => {
    urls.push(new URL(String(url)).hostname);
    if (String(url).includes("oauth2")) {
      const b = init?.body as URLSearchParams;
      assert.equal(b.get("grant_type"), "refresh_token");
      assert.equal(b.get("refresh_token"), env.GMAIL_REFRESH_TOKEN);
      return Response.json({ access_token: "acceso-temporal" });
    }
    const h = new Headers(init?.headers);
    assert.equal(h.get("Authorization"), "Bearer acceso-temporal");
    assert.equal(h.get("Content-Type"), "message/rfc822");
    const m = String(init?.body);
    assert.match(m, /^To: cliente@example\.test\r$/m);
    assert.match(m, /^Bcc: archivo@example\.test\r$/m);
    assert.match(m, /filename="COT-000001-v2\.pdf"/);
    const pdf = m.split("filename=")[1].split("\r\n\r\n")[1].split("\r\n--")[0];
    assert.deepEqual(new Uint8Array(Buffer.from(pdf, "base64")), datos.pdf);
    return Response.json({ id: "19a0b1c2d3e4f567" });
  };
  const config = configCorreo(env)!;
  assert.equal(
    await enviarPdfCotizacion(config, datos, falso),
    null,
    "sin conectar no envía",
  );
  assert.equal(urls.length, 0);
  const lista = await conectarCorreo(config, falso);
  assert.equal(
    await enviarPdfCotizacion(lista!, datos, falso),
    "00000000-0000-0000-19a0-b1c2d3e4f567",
  );
  assert.deepEqual(urls, ["oauth2.googleapis.com", "gmail.googleapis.com"]);
});

test("Gmail: permiso rechazado, error y corte no se dan por enviados", async () => {
  const config = configCorreo(env)!;
  assert.equal(
    await conectarCorreo(config, async () =>
      Response.json({ error: "invalid_grant" }, { status: 400 }),
    ),
    null,
  );
  const lista = { ...config, token: "acceso-temporal" } as typeof config;
  assert.equal(
    await enviarPdfCotizacion(
      lista,
      datos,
      async () => new Response("", { status: 500 }),
    ),
    null,
  );
  assert.equal(
    await enviarPdfCotizacion(lista, datos, async () => {
      throw new Error("corte");
    }),
    null,
  );
});

test("Gmail: asunto con tildes y sin inyección de encabezados", () => {
  const base = { id, from: "a@example.test", to: "b@example.test", texto: "x" };
  const asunto = "Cotización de reparación y revisión técnica del camión ñandú";
  const m = mensajeMime({ ...base, asunto });
  const trozos = [...m.matchAll(/=\?UTF-8\?B\?([^?]+)\?=/g)];
  assert.ok(trozos.length > 1);
  assert.equal(
    trozos.map((t) => Buffer.from(t[1], "base64").toString()).join(""),
    asunto,
  );
  assert.doesNotMatch(
    mensajeMime({ ...base, asunto: "Hola\r\nBcc: otro@example.test" }),
    /^Bcc:/m,
  );
  assert.throws(() =>
    mensajeMime({ ...base, to: "b@example.test\r\nBcc: c@x.test", asunto }),
  );
  assert.match(uuidDeGmail("19a0b1c2d3e4f567"), /^[0-9a-f-]{36}$/);
});

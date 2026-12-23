// PT-34.1: autoriza la cuenta de Gmail del negocio y muestra las variables para Vercel.
// Se ejecuta en la PC del responsable. No guarda nada ni envía datos fuera de Google.
//   npm run gmail:conectar
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { createInterface } from "node:readline/promises";
import { permisosGmail } from "../src/lib/sistema/gmail.ts";

if (!process.stdout.isTTY || !process.stdin.isTTY)
  throw new Error("Ejecuta el script en una terminal interactiva.");
const consola = createInterface({
  input: process.stdin,
  output: process.stdout,
});
const clientId = (await consola.question("ID de cliente de Google: ")).trim();
const clientSecret = (
  await consola.question("Secreto del cliente de Google: ")
).trim();
consola.close();

const aleatorio = () => randomBytes(32).toString("base64url");
const estado = aleatorio(),
  verificador = aleatorio();
let recibir: (codigo: string) => void, fallar: (e: Error) => void;
const codigo = new Promise<string>((ok, mal) => {
  recibir = ok;
  fallar = mal;
});
const servidor = createServer((req, res) => {
  const u = new URL(req.url ?? "/", "http://127.0.0.1");
  const c = u.searchParams.get("code");
  if (u.pathname !== "/" || u.searchParams.get("state") !== estado) {
    res.writeHead(404).end();
    return;
  }
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end(
    c
      ? "Listo. Vuelve a la terminal."
      : "No se autorizó. Vuelve a la terminal.",
  );
  if (c) recibir(c);
  else fallar(new Error("No se autorizó la cuenta."));
});
await new Promise<void>((ok) => servidor.listen(0, "127.0.0.1", ok));
const destino = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams(
  {
    client_id: clientId,
    redirect_uri: destino,
    response_type: "code",
    scope: permisosGmail.join(" "),
    access_type: "offline",
    prompt: "consent",
    state: estado,
    code_challenge: createHash("sha256")
      .update(verificador)
      .digest("base64url"),
    code_challenge_method: "S256",
  },
)}`;
console.log(`\nAbre este enlace y entra con el Gmail del negocio:\n\n${url}\n`);
if (process.platform === "win32")
  spawn("rundll32", ["url.dll,FileProtocolHandler", url], {
    detached: true,
    stdio: "ignore",
  })
    .on("error", () => {})
    .unref();
const limite = setTimeout(
  () => fallar(new Error("Pasaron 5 minutos sin respuesta.")),
  300000,
);
try {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: await codigo,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: destino,
      code_verifier: verificador,
    }),
  });
  const t = (await r.json()) as {
    refresh_token?: string;
    id_token?: string;
    scope?: string;
    error?: string;
  };
  if (!r.ok || !t.refresh_token || !t.id_token)
    throw new Error(
      `Google no entregó el permiso (${t.error ?? "sin detalle"}).`,
    );
  if (!t.scope?.includes("gmail.send"))
    throw new Error("Faltó marcar el permiso para enviar correos.");
  const { email } = JSON.parse(
    Buffer.from(t.id_token.split(".")[1], "base64url").toString(),
  ) as { email: string };
  console.log(`Cuenta autorizada. Agrega estas variables en Vercel (Production) y vuelve a publicar.
No las pegues en el código, en un chat ni en un documento.

SEFTING_CORREO_HABILITADO=1
SEFTING_CORREO_MODO=gmail
SEFTING_CORREO_FROM=${email}
GMAIL_CLIENT_ID=${clientId}
GMAIL_CLIENT_SECRET=${clientSecret}
GMAIL_REFRESH_TOKEN=${t.refresh_token}
`);
} catch (e) {
  console.error((e as Error).message);
  process.exitCode = 1;
} finally {
  clearTimeout(limite);
  servidor.close();
  servidor.closeAllConnections();
}

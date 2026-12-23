import { z } from "zod";

// PT-34.1: envío con la cuenta de Gmail del negocio, por la API oficial y con el permiso
// mínimo «gmail.send»: el ERP puede enviar, pero no leer ni borrar correos.

export const permisosGmail = [
  "openid",
  "email",
  "https://www.googleapis.com/auth/gmail.send",
];
const urlToken = "https://oauth2.googleapis.com/token";
const urlEnvio =
  "https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media";

export const credencialesGmail = z.object({
  clientId: z.string().regex(/^[\w-]{10,200}\.apps\.googleusercontent\.com$/),
  clientSecret: z.string().regex(/^[\w-]{10,200}$/),
  refreshToken: z.string().regex(/^[\w/.-]{20,1000}$/),
});
export type CredencialesGmail = z.infer<typeof credencialesGmail>;

export function leerCredencialesGmail(env: Record<string, string | undefined>) {
  const r = credencialesGmail.safeParse({
    clientId: env.GMAIL_CLIENT_ID,
    clientSecret: env.GMAIL_CLIENT_SECRET,
    refreshToken: env.GMAIL_REFRESH_TOKEN,
  });
  return r.success ? r.data : null;
}

/** Permiso temporal de envío. Nulo si Google rechazó la conexión o no respondió. */
export async function tokenGmail(
  c: CredencialesGmail,
  transporte: typeof fetch = fetch,
) {
  try {
    const r = await transporte(urlToken, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        grant_type: "refresh_token",
        client_id: c.clientId,
        client_secret: c.clientSecret,
        refresh_token: c.refreshToken,
      }),
    });
    if (!r.ok) return null;
    const p = z
      .object({ access_token: z.string().min(10) })
      .safeParse(await r.json());
    return p.success ? p.data.access_token : null;
  } catch {
    return null;
  }
}

const base64 = (datos: string | Uint8Array) =>
  Buffer.from(datos)
    .toString("base64")
    .replace(/.{76}(?=.)/g, "$&\r\n");
/** Asunto con tildes según RFC 2047, en trozos que no parten un carácter. */
function asuntoMime(texto: string) {
  const trozos: string[] = [];
  let actual = "";
  for (const letra of texto.replace(/[\r\n]+/g, " ")) {
    if (Buffer.byteLength(actual + letra) > 42) {
      trozos.push(actual);
      actual = "";
    }
    actual += letra;
  }
  trozos.push(actual);
  return trozos
    .map((t) => `=?UTF-8?B?${Buffer.from(t).toString("base64")}?=`)
    .join("\r\n ");
}

export type CorreoMime = {
  from: string;
  to: string;
  copia?: string | null;
  asunto: string;
  texto: string;
  /** Identifica el envío: sirve de separador y de Message-ID. */
  id: string;
  adjunto?: { nombre: string; tipo: string; datos: Uint8Array };
};

/** Mensaje completo. Las direcciones y el nombre del adjunto llegan ya validados. */
export function mensajeMime(m: CorreoMime) {
  for (const v of [m.from, m.to, m.copia ?? "", m.id, m.adjunto?.nombre ?? ""])
    if (/[\r\n"<>]/.test(v)) throw new Error("Encabezado de correo inválido");
  const separador = `sefting-${m.id}`;
  const partes = [
    `Content-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n${base64(m.texto)}`,
  ];
  if (m.adjunto)
    partes.push(
      `Content-Type: ${m.adjunto.tipo}\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${m.adjunto.nombre}"\r\n\r\n${base64(m.adjunto.datos)}`,
    );
  return [
    `From: ${m.from}`,
    `To: ${m.to}`,
    ...(m.copia && m.copia !== m.to ? [`Bcc: ${m.copia}`] : []),
    `Subject: ${asuntoMime(m.asunto)}`,
    `Message-ID: <${m.id}@sefting.invalid>`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${separador}"`,
    "",
    ...partes.flatMap((p) => [`--${separador}`, p]),
    `--${separador}--`,
    "",
  ].join("\r\n");
}

/** La base guarda el código del proveedor como UUID; el de Gmail son 16 dígitos hexadecimales. */
export const uuidDeGmail = (id: string) => {
  const h = id.padStart(32, "0");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

/** Código del mensaje aceptado por Gmail, o nulo si el resultado no es seguro. */
export async function enviarGmail(
  token: string,
  m: CorreoMime,
  transporte: typeof fetch = fetch,
) {
  try {
    const r = await transporte(urlEnvio, {
      method: "POST",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "message/rfc822",
      },
      body: mensajeMime(m),
    });
    if (!r.ok) return null;
    const p = z
      .object({ id: z.string().regex(/^[0-9a-f]{8,32}$/) })
      .safeParse(await r.json());
    return p.success ? uuidDeGmail(p.data.id) : null;
  } catch {
    return null;
  }
}

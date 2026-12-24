import { z } from "zod";
import {
  enviarGmail,
  leerCredencialesGmail,
  tokenGmail,
  type CredencialesGmail,
} from "./gmail.ts";

const correo = z
  .email()
  .max(120)
  .refine((s) => !/[\r\n,;<>"]/.test(s));
export const correoValido = correo;
export const estadoCorreo = z.object({
  estado: z.enum(["reservado", "aceptado", "incierto"]),
  registrada: z.string(),
  resuelta: z.string().nullable(),
});

// SEFTING_CORREO_MODO: «gmail» (cuenta del negocio), «simulado» o vacío (Resend).
// Simulado arma y verifica el envío sin llamar al proveedor ni reservarlo.
// SEFTING_CORREO_COPIA: buzón de archivo (el Gmail que designe el negocio) en copia oculta.
export type ConfigCorreo =
  | { modo: "resend"; from: string; key: string; copia: string | null }
  | { modo: "simulado"; from: string; key: null; copia: string | null }
  | {
      modo: "gmail";
      from: string;
      key: null;
      copia: string | null;
      gmail: CredencialesGmail;
      /** Lo agrega `conectarCorreo`; sin él no se envía. */
      token?: string;
    };

export function configCorreo(
  env: Record<string, string | undefined>,
): ConfigCorreo | null {
  if (env.SEFTING_CORREO_HABILITADO !== "1") return null;
  const from = correo.safeParse(env.SEFTING_CORREO_FROM);
  if (!from.success) return null;
  let copia: string | null = null;
  if (env.SEFTING_CORREO_COPIA) {
    const c = correo.safeParse(env.SEFTING_CORREO_COPIA);
    if (!c.success) return null;
    copia = c.data;
  }
  if (env.SEFTING_CORREO_MODO === "simulado")
    return { modo: "simulado", from: from.data, key: null, copia };
  if (env.SEFTING_CORREO_MODO === "gmail") {
    const gmail = leerCredencialesGmail(env);
    return gmail && { modo: "gmail", from: from.data, key: null, copia, gmail };
  }
  const key = env.SEFTING_CORREO_API_KEY;
  if (!key || !/^re_[A-Za-z0-9_-]{8,200}$/.test(key)) return null;
  return { modo: "resend", from: from.data, key, copia };
}

/**
 * Comprueba la conexión antes de reservar el envío: si Google rechaza el permiso, no se
 * gasta el intento de esa cotización o comprobante. Nulo si no hay conexión.
 */
export async function conectarCorreo(
  config: ConfigCorreo,
  transport: typeof fetch = fetch,
): Promise<ConfigCorreo | null> {
  if (config.modo !== "gmail") return config;
  const token = await tokenGmail(config.gmail, transport);
  return token ? { ...config, token } : null;
}

type Envio = {
  id: string;
  /** Prefijo de la clave que evita duplicados en Resend. */
  clase: "cotizacion" | "comprobante" | "reporte" | "documento";
  to: string;
  asunto: string;
  text: string;
  adjunto?: { nombre: string; tipo: string; datos: Uint8Array };
};

const pdfValido = (pdf: Uint8Array) =>
  pdf.length >= 5 && Buffer.from(pdf.subarray(0, 5)).toString() === "%PDF-";

/** Código del proveedor, o nulo si no aceptó el correo o no se sabe. */
export async function enviarCorreo(
  config: ConfigCorreo,
  d: Envio,
  transport: typeof fetch = fetch,
) {
  if (
    !z.uuid().safeParse(d.id).success ||
    !correo.safeParse(d.to).success ||
    !d.text.trim() ||
    d.text.length > 2000 ||
    (d.adjunto && d.adjunto.datos.length > 5 * 1024 * 1024)
  )
    return null;
  if (config.modo === "gmail")
    return config.token
      ? enviarGmail(
          config.token,
          {
            id: d.id,
            from: config.from,
            to: d.to,
            copia: config.copia,
            asunto: d.asunto,
            texto: d.text,
            adjunto: d.adjunto,
          },
          transport,
        )
      : null;
  if (config.modo !== "resend") return null;
  try {
    const res = await transport("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + config.key,
        "Content-Type": "application/json",
        "Idempotency-Key": `sefting-${d.clase}/${d.id}`,
      },
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify({
        from: config.from,
        to: [d.to],
        ...(config.copia && config.copia !== d.to
          ? { bcc: [config.copia] }
          : {}),
        subject: d.asunto,
        text: d.text,
        ...(d.adjunto
          ? {
              attachments: [
                {
                  filename: d.adjunto.nombre,
                  content: Buffer.from(d.adjunto.datos).toString("base64"),
                },
              ],
            }
          : {}),
      }),
    });
    if (!res.ok) return null;
    const p = z.object({ id: z.uuid() }).safeParse(await res.json());
    return p.success ? p.data.id : null;
  } catch {
    return null;
  }
}

export async function enviarPdfCotizacion(
  config: ConfigCorreo,
  d: {
    id: string;
    to: string;
    codigo: string;
    version: number;
    text: string;
    pdf: Uint8Array;
  },
  transport: typeof fetch = fetch,
) {
  if (
    !/^COT-\d+$/.test(d.codigo) ||
    !Number.isSafeInteger(d.version) ||
    d.version < 1 ||
    !pdfValido(d.pdf)
  )
    return null;
  return enviarCorreo(
    config,
    {
      ...d,
      clase: "cotizacion",
      asunto: `${d.codigo} · versión ${d.version}`,
      adjunto: {
        nombre: `${d.codigo}-v${d.version}.pdf`,
        tipo: "application/pdf",
        datos: d.pdf,
      },
    },
    transport,
  );
}

// PT-34.2: estado de cuenta, actas y orden de compra.
export async function enviarPdfDocumento(
  config: ConfigCorreo,
  d: {
    id: string;
    to: string;
    asunto: string;
    archivo: string;
    text: string;
    pdf: Uint8Array;
  },
  transport: typeof fetch = fetch,
) {
  if (!/^[A-Za-z0-9-]{1,80}\.pdf$/.test(d.archivo) || !pdfValido(d.pdf))
    return null;
  return enviarCorreo(
    config,
    {
      id: d.id,
      clase: "documento",
      to: d.to,
      asunto: d.asunto,
      text: d.text,
      adjunto: { nombre: d.archivo, tipo: "application/pdf", datos: d.pdf },
    },
    transport,
  );
}

// PT-26.3: comprobante aceptado (boleta o factura) al correo registrado del cliente.
export async function enviarPdfComprobante(
  config: ConfigCorreo,
  d: {
    id: string;
    to: string;
    numeracion: string;
    tipo: "boleta" | "factura";
    text: string;
    pdf: Uint8Array;
  },
  transport: typeof fetch = fetch,
) {
  if (
    !/^(?:[BF][A-Z0-9]{3}|E\d{3}|EB\d{2})-\d{1,8}$/.test(d.numeracion) ||
    !pdfValido(d.pdf)
  )
    return null;
  return enviarCorreo(
    config,
    {
      ...d,
      clase: "comprobante",
      asunto: `${d.tipo === "factura" ? "Factura electrónica" : "Boleta de venta electrónica"} ${d.numeracion}`,
      adjunto: {
        nombre: `${d.numeracion}.pdf`,
        tipo: "application/pdf",
        datos: d.pdf,
      },
    },
    transport,
  );
}

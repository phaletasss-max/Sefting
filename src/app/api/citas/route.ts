import { getCompany } from "@/lib/db/public";
import { appointment } from "@/lib/cita";
import { services, whatsapp } from "@/content/site";
import { storeAppointment } from "@/lib/db/solicitudes";

const attempts = new Map<string, { count: number; expires: number }>();

export async function POST(request: Request) {
  const now = Date.now();
  for (const [key, limit] of attempts)
    if (limit.expires <= now) attempts.delete(key);
  const ip =
    request.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  const limit = attempts.get(ip) ?? { count: 0, expires: now + 60_000 };
  if (++limit.count > 8)
    return Response.json(
      { error: "Demasiados intentos. Espera un minuto." },
      { status: 429 },
    );
  if (attempts.size < 5000 || attempts.has(ip)) attempts.set(ip, limit);

  const payload = await request.text();
  if (payload.length > 8192)
    return Response.json(
      { error: "Solicitud demasiado grande." },
      { status: 413 },
    );
  const parsed = appointment.safeParse(
    await Promise.resolve()
      .then(() => JSON.parse(payload))
      .catch(() => null),
  );
  if (!parsed.success)
    return Response.json(
      {
        error:
          "Revisa los datos de la cita, en especial la placa, el teléfono y la fecha.",
      },
      { status: 400 },
    );
  const { token, nombre, telefono, placa, servicio, fecha, mensaje } =
    parsed.data;
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (secret) {
    let verified = false;
    try {
      const result = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: new URLSearchParams({ secret, response: token || "" }),
          signal: AbortSignal.timeout(5000),
        },
      );
      verified = result.ok && (await result.json()).success === true;
    } catch {}
    if (!verified)
      return Response.json(
        { error: "Completa la verificación y vuelve a intentarlo." },
        { status: 400 },
      );
  }
  const name = services.find((item) => item.slug === servicio)?.name;
  const url = whatsapp(
    [
      `Hola, quisiera agendar una cita para ${name}.`,
      `Nombre: ${nombre}`,
      `Teléfono: ${telefono}`,
      `Placa: ${placa}`,
      `Fecha preferida: ${fecha}`,
      mensaje && `Mensaje: ${mensaje}`,
    ]
      .filter(Boolean)
      .join("\n"),
    (await getCompany()).whatsapp,
  );
  if (!url)
    return Response.json(
      { error: "WhatsApp no está disponible en este momento." },
      { status: 503 },
    );
  const saved = await storeAppointment({
    nombre,
    telefono,
    placa,
    servicio,
    fecha,
    mensaje,
  }).catch(() => false);
  return Response.json({ url, saved });
}

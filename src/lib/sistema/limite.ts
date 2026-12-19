import "server-only";
import { headers } from "next/headers";

const intentos = new Map<string, { count: number; until: number }>();

/** Hasta 10 intentos por minuto y por IP en los formularios públicos de acceso. */
export async function allowed() {
  const now = Date.now();
  for (const [key, value] of intentos)
    if (value.until <= now) intentos.delete(key);
  const ip =
    (await headers()).get("x-vercel-forwarded-for")?.split(",")[0] || "local";
  const value = intentos.get(ip) ?? { count: 0, until: now + 60_000 };
  if (intentos.size < 10_000) intentos.set(ip, value);
  return ++value.count <= 10;
}

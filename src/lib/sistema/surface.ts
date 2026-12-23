export type SiteSurface = "admin" | "landing";

export function siteSurface(value: string | undefined): SiteSurface {
  return value === "landing" ? "landing" : "admin";
}

// Rutas que llama Vercel según vercel.json; cada una exige su propio CRON_SECRET.
const CRONS = [
  "/api/cron/consulta-fiscal",
  "/api/cron/limpieza",
  "/api/cron/reportes",
];

export function surfaceRoute(mode: SiteSurface, path: string) {
  const internal = path === "/sistema" || path.startsWith("/sistema/");
  if (CRONS.includes(path)) return mode === "admin" ? "pass" : "not-found";
  if (mode === "landing") return internal ? "not-found" : "pass";
  if (path === "/") return "panel";
  if (path === "/robots.txt") return "robots";
  // Enlace de un solo uso para crear una cuenta (PT-11.7): sefting.vercel.app/<código>.
  if (/^\/[A-Za-z0-9_-]{43}$/.test(path)) return "registro";
  if (
    internal ||
    [
      "/favicon.ico",
      "/media/favicon-sefting.png",
      "/media/logo-sefting.webp",
    ].includes(path)
  )
    return "pass";
  return "not-found";
}

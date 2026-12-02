export type SiteSurface = "admin" | "landing";

export function siteSurface(value: string | undefined): SiteSurface {
  return value === "landing" ? "landing" : "admin";
}

export function surfaceRoute(mode: SiteSurface, path: string) {
  const internal = path === "/sistema" || path.startsWith("/sistema/");
  if (mode === "landing") return internal ? "not-found" : "pass";
  if (path === "/") return "panel";
  if (path === "/robots.txt") return "robots";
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

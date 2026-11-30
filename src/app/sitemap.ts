import type { MetadataRoute } from "next";
import { services, site } from "@/content/site";
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    "",
    "/repuestos",
    "/cita",
    "/privacidad",
    ...services.map((s) => `/servicios/${s.slug}`),
  ].map((path) => ({ url: new URL(path || "/", site.url).href }));
}

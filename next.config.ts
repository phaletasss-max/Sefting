import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  // Fotos de evidencia (PT-16): llegan reducidas desde el navegador; el límite cubre el
  // original de hasta 8 MB cuando el navegador no puede reducirlo.
  experimental: { serverActions: { bodySizeLimit: "9mb" } },
  async headers() {
    return [
      {
        source: "/sistema/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          {
            key: "Content-Security-Policy",
            value:
              "default-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'" +
              (process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""),
          },
        ],
      },
    ];
  },
  outputFileTracingIncludes: {
    "/": ["./public/media/hero/auto.*"],
    "/repuestos": ["./public/media/productos/**/*.webp"],
  },
};

export default config;

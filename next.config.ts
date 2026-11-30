import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  outputFileTracingIncludes: {
    "/": ["./public/media/hero/auto.*"],
    "/repuestos": ["./public/media/productos/**/*.webp"],
  },
};

export default config;

import type { NextConfig } from "next";

const config: NextConfig = {
  agentRules: false,
  outputFileTracingIncludes: {
    "/repuestos": ["./public/media/productos/**/*.webp"],
  },
};

export default config;

#!/usr/bin/env bash
set -euo pipefail
base=88e07b679a76fbd85115a9c3dc7ca3590977eafa
git diff --exit-code "$base" HEAD -- 'src/app/(publico)' src/app/api src/app/layout.tsx src/app/robots.ts src/app/sitemap.ts src/components src/content src/lib/db src/lib/public-contract.ts src/lib/sistema/surface.ts src/proxy.ts public
# Existing Phase 1 permits 4 MB server actions for private evidence, nothing else.
diff -u <(git show "$base:next.config.ts") <(sed '/^  experimental: { serverActions: { bodySizeLimit: "4mb" } },$/d' next.config.ts)
echo "PASS 14-contrato-publico-sin-cambios"

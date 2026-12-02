#!/usr/bin/env bash
set -euo pipefail
# Only the disposable DB launched in this job.
db=$(docker ps --filter 'name=^/supabase_db_' --format '{{.Names}}')
test "$(printf '%s\n' "$db" | wc -l)" -eq 1
test -n "$db"
sql() { docker exec -i "$db" psql -X -U postgres -d postgres -v ON_ERROR_STOP=1; }
supabase db reset --local --version 20261202042148
sql < scripts/ci/erp-legacy-seed.sql
supabase migration up --local
sql < scripts/ci/erp-legacy-check.sql
for f in $(find supabase/rollback -name '202612020500*.sql' | sort -r); do
 sql < "$f"
 if [[ "$f" == *50001* ]]; then sql < scripts/ci/erp-rollback-check.sql; fi
done
sql < scripts/ci/erp-legacy-rollback-final.sql
envfile=$(mktemp)
supabase status -o env > "$envfile"
source "$envfile"
rm -f "$envfile"
ERP_TEST_SUPABASE_URL="$API_URL" ERP_TEST_SUPABASE_SERVICE_KEY="$SERVICE_ROLE_KEY" ERP_TEST_CONFIRM=DISPOSABLE_LOCAL node scripts/ci/erp-remove-empty-bucket.mjs
supabase db reset --local
echo 'PASS 13-migraciones-reversion-conciliadas'

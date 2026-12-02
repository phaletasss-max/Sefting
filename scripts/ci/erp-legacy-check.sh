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
supabase db reset --local

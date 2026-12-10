#!/usr/bin/env bash
# Ensayo aislado: solo contenedor efímero sin red y datos ficticios.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp="$(mktemp -d)"
name="sefting-restore-$$"
trap 'docker rm -f "$name" >/dev/null 2>&1 || true; rm -rf "$tmp"' EXIT
umask 077
docker run --rm -d --name "$name" --network none -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17 >/dev/null
for ((i=0;i<60;i++)); do
  if docker exec "$name" pg_isready -U postgres >/dev/null 2>&1; then break; fi
  sleep 1
done
# pg_isready puede responder durante la inicialización; esperar también la conexión real.
for ((i=0;i<30;i++)); do
  if docker exec "$name" psql -X -U postgres -d postgres -Atqc 'select 1' >/dev/null 2>&1; then break; fi
  sleep 1
done
psql_db() { local base="$1"; shift; docker exec -i "$name" psql -X -U postgres -d "$base" -v ON_ERROR_STOP=1 "$@"; }
psql_db postgres <<'SQL'
create role anon;
create role authenticated;
create role service_role bypassrls;
create database sefting_origen;
create database sefting_restaurada;
SQL
psql_db sefting_origen < scripts/restauracion-fixture.sql
for archivo in supabase/migrations/*.sql; do
  printf 'Migración: %s\n' "$archivo"
  psql_db sefting_origen -q < "$archivo" >/dev/null
done
{ printf "select set_config('sefting.datos_ejemplo','si',false);\n"; cat supabase/datos-ejemplo.sql; } | psql_db sefting_origen -q >/dev/null
# Mantener ACL y RLS del dump; mismos roles sintéticos en ambos destinos.
docker exec "$name" pg_dump -U postgres -d sefting_origen --format=custom --no-owner > "$tmp/respaldo.dump"
docker exec -i "$name" pg_restore --list < "$tmp/respaldo.dump" > "$tmp/lista"
test -s "$tmp/lista"
docker exec -i "$name" pg_restore -U postgres -d sefting_restaurada --no-owner --exit-on-error --single-transaction < "$tmp/respaldo.dump"
for base in sefting_origen sefting_restaurada; do
  psql_db "$base" -At -F '|' < supabase/diagnostico-migraciones.sql > "$tmp/$base.diagnostico"
  psql_db "$base" -At -F '|' <<'SQL' > "$tmp/$base.controles"
select 'clientes',count(*),md5(coalesce(string_agg(to_jsonb(c)::text,',' order by c.id),'')) from public.clientes c;
select 'vehiculos',count(*),md5(coalesce(string_agg(to_jsonb(v)::text,',' order by v.id),'')) from public.vehiculos v;
select 'productos',count(*),md5(coalesce(string_agg(to_jsonb(p)::text,',' order by p.legacy_id),'')) from public.productos p;
select 'existencias',count(*),md5(coalesce(string_agg(to_jsonb(e)::text,',' order by e.legacy_id),'')) from public.existencias e;
select 'roles',has_function_privilege('authenticated','public.pendientes_fiscales_servicio(text)','EXECUTE'),has_function_privilege('service_role','public.pendientes_fiscales_servicio(text)','EXECUTE');
select 'rls',relrowsecurity from pg_class where oid='storage.objects'::regclass;
select 'bucket',public,file_size_limit from storage.buckets where id='archivo-fiscal';
SQL
done
diff -u "$tmp/sefting_origen.diagnostico" "$tmp/sefting_restaurada.diagnostico"
diff -u "$tmp/sefting_origen.controles" "$tmp/sefting_restaurada.controles"
grep -Eq '^clientes\|3\|' "$tmp/sefting_restaurada.controles"
grep -Eq '^vehiculos\|4\|' "$tmp/sefting_restaurada.controles"
grep -Eq '^productos\|8\|' "$tmp/sefting_restaurada.controles"
grep -Eq '^existencias\|5\|' "$tmp/sefting_restaurada.controles"
grep -Fx 'roles|f|t' "$tmp/sefting_restaurada.controles"
grep -Fx 'rls|t' "$tmp/sefting_restaurada.controles"
grep -Fx 'bucket|f|8388608' "$tmp/sefting_restaurada.controles"
if grep -Eq '\|f$' "$tmp/sefting_restaurada.diagnostico"; then
  echo "Diagnóstico contiene migraciones no verificadas" >&2; exit 1
fi
echo "Ensayo PostgreSQL 17: restauración sintética, diagnósticos, datos y ACL coinciden."

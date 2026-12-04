// Une las migraciones pendientes en un solo SQL para el SQL Editor de Supabase de producción.
//
// Uso:
//   node scripts/sql-produccion.mjs <desde> <hasta> <salida.sql> <migración previa> "<SQL: previa aplicada>" "<SQL: ya aplicada>"
//
// Ejemplo (una migración nueva 20261204000100_kardex_valorizado):
//   node scripts/sql-produccion.mjs 20261204000100 20261204000100_zzz supabase/aplicar-produccion-kardex.sql \
//     20261203002300_entrega_con_saldo "to_regclass('public.autorizaciones_entrega') is not null" \
//     "to_regprocedure('public.kardex_valorizado_erp(text, text, date, date)') is not null"
//
// <hasta> se compara como texto con el nombre del archivo: usa un sufijo como _zzz para incluirlo.
// El SQL resultante corre en una transacción, se niega a correr si falta la migración previa
// o si ya se aplicó, y registra las versiones en supabase_migrations.schema_migrations.
// Pruébalo sobre una base PGlite con las migraciones anteriores antes de entregarlo.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const dir = fileURLToPath(new URL("../supabase/migrations", import.meta.url));
const [desde, hasta, salida, previa, previaSql, marcaSql] =
  process.argv.slice(2);
const archivos = readdirSync(dir)
  .filter((a) => a.endsWith(".sql") && a >= desde && a <= hasta)
  .sort();
let out = `-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (${archivos.length} ${archivos.length === 1 ? "archivo" : "archivos"})
-- ${archivos[0]} … ${archivos.at(-1)}
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (${previaSql}) then
    raise exception 'Falta una migración anterior (${previa}). Aplica primero las migraciones previas.';
  end if;
  if ${marcaSql} then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;
`;
for (const a of archivos) {
  out += `\n-- ---------------------------------------------------------------------\n-- ${a}\n-- ---------------------------------------------------------------------\n\n`;
  out += readFileSync(`${dir}/${a}`, "utf8").replace(/\s+$/, "") + "\n";
}
const filas = archivos
  .map((a) => {
    const [version, ...resto] = a.replace(/\.sql$/, "").split("_");
    return `('${version}','${resto.join("_")}')`;
  })
  .join(",\n      ");
out += `
-- ---------------------------------------------------------------------
-- Registro en el historial de migraciones de Supabase (si existe)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  create temp table _migraciones_sefting (v text, n text) on commit drop;
  insert into _migraciones_sefting values
      ${filas};
  if exists (select 1 from information_schema.columns
             where table_schema = 'supabase_migrations'
               and table_name = 'schema_migrations' and column_name = 'name') then
    execute 'insert into supabase_migrations.schema_migrations (version, name)
             select v, n from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  else
    execute 'insert into supabase_migrations.schema_migrations (version)
             select v from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  end if;
end $$;

commit;
`;
writeFileSync(salida, out);
console.log(`${archivos.length} migración(es) en ${salida}`);

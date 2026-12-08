-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261204000100_actas_danos.sql … 20261204000100_actas_danos.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.autorizaciones_entrega') is not null and to_regclass('public.materiales_orden') is null) then
    raise exception 'Falta una migración anterior (20261203002300_entrega_con_saldo y la reconciliación de la línea abandonada 20261202050000-20261202090005). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('privado.validar_danos_acta(jsonb)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261204000100_actas_danos.sql
-- ---------------------------------------------------------------------

-- PT-16.2: daños independientes por zona.
create function privado.validar_danos_acta(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare d jsonb; resultado jsonb := '[]'::jsonb; nota text;
begin
 if jsonb_typeof(p) is distinct from 'array' then raise exception 'Los daños deben ser una lista' using errcode='22023'; end if;
 if jsonb_array_length(p)>30 then raise exception 'Registra hasta 30 daños por acta' using errcode='22023'; end if;
 for d in select value from jsonb_array_elements(p) loop
  if jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(d->'zona') is distinct from 'string' or jsonb_typeof(d->'tipo') is distinct from 'string' or jsonb_typeof(d->'observacion') is distinct from 'string'
    or (d->>'zona') not in ('parachoques_delantero','capo','parabrisas','izquierdo_delantero','derecho_delantero','techo','izquierdo_trasero','derecho_trasero','luna_trasera','maletera','parachoques_trasero') or (d->>'tipo') not in ('choque','abolladura','rayon','pintura','hueco','oxido','rotura','pieza_suelta','otro') then raise exception 'Selecciona una zona y un tipo de daño válidos' using errcode='22023'; end if;
  nota := regexp_replace(d->>'observacion','^\s+|\s+$','','g');
  if length(nota) not between 1 and 300 then raise exception 'Escribe una observación de 1 a 300 caracteres por daño' using errcode='22023'; end if;
  resultado := resultado || jsonb_build_array(jsonb_build_object('zona',d->>'zona','tipo',d->>'tipo','observacion',nota));
 end loop;
 return resultado;
end $$;
revoke all on function privado.validar_danos_acta(jsonb) from public, anon, authenticated, service_role;
create or replace function privado.revision_acta(p jsonb) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_puntos constant text[] := array['pintura', 'parabrisas', 'lunas', 'espejos', 'luces', 'aros', 'tapas',
    'llantas', 'repuesto', 'herramientas', 'plumillas', 'radio', 'tapiz'];
  v_items jsonb;
  v_detalle text;
  v_objetos text;
  v_llaves text;
  v_resultado jsonb;
begin
  if p is null or p = '{}'::jsonb or jsonb_typeof(p) = 'null' then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'items') is distinct from 'object' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  v_items := p->'items';
  if (select count(*) from jsonb_object_keys(v_items)) <> cardinality(v_puntos)
     or exists (
       select 1 from jsonb_each(v_items) e
       where not (e.key = any (v_puntos)) or jsonb_typeof(e.value) <> 'string'
         or e.value #>> '{}' not in ('bien', 'danado', 'falta')
     ) then
    raise exception 'Revisa todos los puntos del vehículo' using errcode = '22023';
  end if;
  v_detalle := btrim(coalesce(p->>'detalle', ''));
  v_objetos := btrim(coalesce(p->>'objetos', ''));
  v_llaves := btrim(coalesce(p->>'llaves', ''));
  if length(v_detalle) > 1000 or length(v_objetos) > 500 or v_llaves !~ '^([0-9]{1,2})?$' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  if v_detalle = '' and exists (select 1 from jsonb_each_text(v_items) e where e.value <> 'bien') then
    raise exception 'Describe los daños o faltantes marcados' using errcode = '22023';
  end if;
  v_resultado := jsonb_build_object('items', v_items, 'detalle', v_detalle, 'objetos', v_objetos,
    'llaves', nullif(v_llaves, '')::integer);
  if p ? 'danos' then
    v_resultado := v_resultado || jsonb_build_object('danos', privado.validar_danos_acta(p->'danos'));
  end if;
  return v_resultado;
end $$;

revoke all on function privado.revision_acta(jsonb) from public, anon, authenticated, service_role;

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
      ('20261204000100','actas_danos');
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

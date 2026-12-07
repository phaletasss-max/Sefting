-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207100400_lecturas_conteo_idempotentes.sql … 20261207100400_lecturas_conteo_idempotentes.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.compras_por_recibir_erp()') is not null) then
    raise exception 'Falta una migración anterior (20261207100300_rol_almacen). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.lecturas_conteo_erp') is not null or to_regprocedure('public.registrar_lectura_conteo_erp(uuid,uuid,text,numeric,boolean)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207100400_lecturas_conteo_idempotentes.sql
-- ---------------------------------------------------------------------

-- PT-06.3: cada solicitud de captura se registra una sola vez.
-- Mantiene la función anterior para compatibilidad; el nuevo cliente debe usar este RPC.
create table privado.lecturas_conteo_erp (
  id uuid primary key,
  conteo_id uuid not null references public.conteos_erp(id),
  operador_id uuid not null references public.perfiles(id),
  codigo text not null,
  cantidad numeric(14,4) not null,
  sumar boolean not null,
  respuesta jsonb not null,
  registrada timestamptz not null default now()
);
alter table privado.lecturas_conteo_erp enable row level security;
revoke all on privado.lecturas_conteo_erp from public, anon, authenticated, service_role;

create function public.registrar_lectura_conteo_erp(
  p_solicitud uuid, p_conteo uuid, p_codigo text, p_cantidad numeric, p_sumar boolean
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_codigo text := btrim(coalesce(p_codigo, ''));
  v_previa privado.lecturas_conteo_erp;
  v_respuesta jsonb;
begin
  perform privado.exigir_permiso('conteo.registrar');
  if v_actor is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_solicitud is null or p_conteo is null or length(v_codigo) not between 1 and 250
    or v_codigo ~ '[[:cntrl:]]' or p_cantidad is null or p_cantidad < 0
    or p_cantidad > 9999999999 or scale(p_cantidad) > 4 or p_sumar is null
    or (p_sumar and p_cantidad = 0) then
    raise exception 'Revisa la solicitud, el código y la cantidad' using errcode = '22023';
  end if;

  -- Serializa también reintentos concurrentes antes de consultar la solicitud.
  perform pg_advisory_xact_lock(hashtextextended(p_solicitud::text, 6303));
  select * into v_previa from privado.lecturas_conteo_erp where id = p_solicitud;
  if found then
    if v_previa.operador_id is distinct from v_actor or v_previa.conteo_id is distinct from p_conteo
      or v_previa.codigo is distinct from v_codigo or v_previa.cantidad is distinct from p_cantidad
      or v_previa.sumar is distinct from p_sumar then
      raise exception 'La solicitud ya fue utilizada con otros datos' using errcode = '22023';
    end if;
    return v_previa.respuesta;
  end if;

  -- La escritura y su comprobante se confirman o revierten juntos.
  v_respuesta := public.registrar_conteo_erp(p_conteo, v_codigo, p_cantidad, p_sumar);
  insert into privado.lecturas_conteo_erp (id, conteo_id, operador_id, codigo, cantidad, sumar, respuesta)
  values (p_solicitud, p_conteo, v_actor, v_codigo, p_cantidad, p_sumar, v_respuesta);
  return v_respuesta;
end $$;
revoke all on function public.registrar_lectura_conteo_erp(uuid,uuid,text,numeric,boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_lectura_conteo_erp(uuid,uuid,text,numeric,boolean)
  to authenticated;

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
      ('20261207100400','lecturas_conteo_idempotentes');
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

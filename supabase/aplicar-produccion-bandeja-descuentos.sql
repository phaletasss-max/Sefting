-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102100_bandeja_descuentos.sql … 20261207102100_bandeja_descuentos.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('privado.autorizaciones_descuento_cotizacion') is not null) then
    raise exception 'Falta una migración anterior (20261207102000_autorizacion_descuentos_cotizacion). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.bandeja_descuentos_erp(text,integer,integer)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102100_bandeja_descuentos.sql
-- ---------------------------------------------------------------------

-- PT-29.2: bandeja administrativa de solicitudes vigentes, incluyendo las obsoletas.
-- El registro conserva la huella autorizada y las decisiones históricas.
create index autorizaciones_descuento_pendientes_idx
  on privado.autorizaciones_descuento_cotizacion(solicitado_en,id) where estado='pendiente';

create function public.bandeja_descuentos_erp(p_estado text default 'pendientes',p_limite integer default 50,p_desde integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  perform privado.exigir_permiso('descuento.autorizar');
  if coalesce(p_estado,'') not in ('pendientes','historial')
    or p_limite is null or p_limite not between 1 and 100 or p_desde is null or p_desde not between 0 and 100000 then
    raise exception 'Filtro inválido' using errcode='22023';
  end if;
  return (
    with base as materialized (
      select a.id,a.cotizacion_id,c.codigo,c.version,a.revision,c.estado as estado_cotizacion,
        coalesce(u.nombre,'Usuario no disponible') as solicitado_por,a.solicitado_en,a.motivo_solicitud,
        a.estado,a.resuelto_en,ru.nombre as resuelto_por,a.motivo_resolucion,
        (a.huella->>'tope')::numeric as tope,(a.huella->>'descuento')::numeric as descuento,
        (a.huella->>'porcentaje')::numeric as porcentaje,(a.huella->>'max_linea')::numeric as max_linea,
        c.estado='borrador' and c.reemplazada_por is null and c.revision=a.revision
          and c.vence >= (statement_timestamp() at time zone 'America/Lima')::date as vigente
      from privado.autorizaciones_descuento_cotizacion a
      join public.cotizaciones_erp c on c.id=a.cotizacion_id
      left join public.perfiles u on u.id=a.solicitado_por
      left join public.perfiles ru on ru.id=a.resuelto_por
      where p_estado='historial' or a.estado='pendiente'
    ), pagina as (
      select b.*,case when b.estado='pendiente' then
        b.vigente and exists(select 1 from privado.autorizaciones_descuento_cotizacion a
          where a.id=b.id and a.huella=privado.huella_descuento_cotizacion(b.cotizacion_id))
        else false end as resoluble
      from base b order by b.solicitado_en desc,b.id desc limit p_limite offset p_desde
    )
    select jsonb_build_object('cantidad',(select count(*) from base),'filas',
      coalesce((select jsonb_agg(to_jsonb(p) order by p.solicitado_en desc,p.id desc) from pagina p),'[]'::jsonb))
  );
end $$;
revoke all on function public.bandeja_descuentos_erp(text,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.bandeja_descuentos_erp(text,integer,integer) to authenticated;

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
      ('20261207102100','bandeja_descuentos');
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

-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101800_fase_comercial_devoluciones.sql … 20261207101800_fase_comercial_devoluciones.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.costos_recuperados_devolucion_erp') is not null) then
    raise exception 'Falta una migración anterior (20261207101700_devolucion_parcial_cobros_costos). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.control_devoluciones_parciales_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101800_fase_comercial_devoluciones.sql
-- ---------------------------------------------------------------------

-- Fase comercial-financiera: autorización operativa restringida, revisión de propuestas y guardias.
-- La ejecución se habilita SOLO por una configuración privada inicializada en false.
-- No se habilita automáticamente al aplicar migraciones ni al desplegar la app.
create table privado.control_devoluciones_parciales_erp (
  unico boolean primary key default true check(unico),
  habilitado boolean not null default false,
  motivo text,
  actualizado timestamptz
);
insert into privado.control_devoluciones_parciales_erp(unico) values(true);
alter table privado.control_devoluciones_parciales_erp enable row level security;
revoke all on privado.control_devoluciones_parciales_erp from public,anon,authenticated,service_role;

create function public.estado_devoluciones_parciales_erp()
returns boolean language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  return coalesce((select habilitado from privado.control_devoluciones_parciales_erp where unico),false);
end $$;
revoke all on function public.estado_devoluciones_parciales_erp() from public,anon,authenticated,service_role;
grant execute on function public.estado_devoluciones_parciales_erp() to authenticated;

create function public.confirmar_devolucion_parcial_erp(p_id uuid,p_venta uuid,p_confirmacion boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  s privado.solicitudes_devolucion_parcial_erp;
  v_habilitado boolean;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  if p_confirmacion is distinct from true then
    raise exception 'Confirma la recepción física y el reembolso previsto' using errcode='22023';
  end if;
  select * into s from privado.solicitudes_devolucion_parcial_erp where id=p_id and venta_id=p_venta;
  if not found then raise exception 'Propuesta no encontrada en esta venta' using errcode='22023'; end if;
  -- Bloquear el interruptor durante la operación y volver a validar en el núcleo.
  select habilitado into v_habilitado from privado.control_devoluciones_parciales_erp where unico for share;
  if v_habilitado is distinct from true then
    raise exception 'Ejecución de devoluciones parciales deshabilitada; falta aprobación de montaje' using errcode='22023';
  end if;
  return privado.ejecutar_devolucion_parcial_erp(s.id);
end $$;
revoke all on function public.confirmar_devolucion_parcial_erp(uuid,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.confirmar_devolucion_parcial_erp(uuid,uuid,boolean) to authenticated;

create or replace function public.solicitudes_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('propuesta',s.propuesta,'motivo',s.motivo,'registrada',s.registrada,'ejecutada',d.registrada,
    'otra_ejecutada',exists(select 1 from privado.devoluciones_parciales_erp x where x.venta_id=s.venta_id and x.id<>s.id))
    order by s.registrada desc,s.id) from
    (select * from privado.solicitudes_devolucion_parcial_erp where venta_id=p_venta
      order by registrada desc,id limit 100) s left join privado.devoluciones_parciales_erp d on d.id=s.id),'[]'::jsonb);
end $$;

-- Impedir que el flujo antiguo de devolución total cree un segundo ajuste.
create function privado.impedir_devolucion_total_tras_parcial() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform 1 from public.ventas_taller where id=new.venta_id for update;
  if exists(select 1 from privado.devoluciones_parciales_erp d where d.venta_id=new.venta_id) then
    raise exception 'La venta tiene devolución parcial: no uses la devolución total antigua' using errcode='22023';
  end if;
  return new;
end $$;
create trigger impedir_devolucion_total_tras_parcial before insert on public.devoluciones_mostrador
  for each row execute function privado.impedir_devolucion_total_tras_parcial();
revoke all on function privado.impedir_devolucion_total_tras_parcial() from public,anon,authenticated,service_role;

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
      ('20261207101800','fase_comercial_devoluciones');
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

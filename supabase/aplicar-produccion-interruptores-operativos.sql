-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261218100000_interruptores_operativos.sql … 20261218100000_interruptores_operativos.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.registrar_firmas_acta(uuid,text,jsonb,uuid)') is not null) then
    raise exception 'Falta una migración anterior (20261216130000_presentacion_firma_acta). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.cambiar_interruptor_erp(text,boolean,text)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261218100000_interruptores_operativos.sql
-- ---------------------------------------------------------------------

-- Interruptores operativos: el administrador habilita o deshabilita desde Configuración las
-- funciones que nacen apagadas (envío de adicionales de OT, devoluciones parciales, devolución
-- de ventas de taller y reembolso por banco). Antes solo se cambiaban con SQL.
-- Cada cambio exige motivo y queda en un historial inmutable. Nada se habilita solo.

alter table privado.control_adicionales_ot
  add column motivo text,
  add column actualizado timestamptz,
  add column actualizado_por uuid references public.perfiles(id);
alter table privado.control_devoluciones_parciales_erp
  add column actualizado_por uuid references public.perfiles(id);

create table privado.cambios_interruptores_erp (
  id uuid primary key default gen_random_uuid(),
  interruptor text not null check (interruptor in
    ('adicionales_ot', 'devoluciones_parciales', 'devoluciones_taller', 'devoluciones_banco')),
  habilitado boolean not null,
  motivo text not null check (length(btrim(motivo)) between 5 and 240),
  registrado timestamptz not null default clock_timestamp(),
  registrado_por uuid not null references public.perfiles(id)
);
create index cambios_interruptores_erp_registrado on privado.cambios_interruptores_erp(registrado desc);
alter table privado.cambios_interruptores_erp enable row level security;
revoke all on privado.cambios_interruptores_erp from public, anon, authenticated, service_role;

create function privado.impedir_editar_cambio_interruptor() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'El historial de interruptores no se modifica' using errcode = '22023';
end $$;
revoke all on function privado.impedir_editar_cambio_interruptor() from public, anon, authenticated, service_role;
create trigger impedir_editar_cambio_interruptor before update or delete on privado.cambios_interruptores_erp
  for each row execute function privado.impedir_editar_cambio_interruptor();

create function public.interruptores_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  d privado.control_devoluciones_parciales_erp;
  a privado.control_adicionales_ot;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración' using errcode = '42501';
  end if;
  select * into d from privado.control_devoluciones_parciales_erp where unico;
  select * into a from privado.control_adicionales_ot where unico;
  return jsonb_build_object(
    'adicionales_ot', coalesce(a.habilitado, false),
    'devoluciones_parciales', coalesce(d.habilitado, false),
    'devoluciones_taller', coalesce(d.taller_habilitado, false),
    'devoluciones_banco', coalesce(d.banco_habilitado, false),
    'historial', coalesce((
      select jsonb_agg(jsonb_build_object('interruptor', c.interruptor, 'habilitado', c.habilitado,
        'motivo', c.motivo, 'registrado', c.registrado, 'por', coalesce(p.nombre, 'Usuario'))
        order by c.registrado desc)
      from (select * from privado.cambios_interruptores_erp order by registrado desc limit 30) c
      left join public.perfiles p on p.id = c.registrado_por), '[]'::jsonb));
end $$;
revoke all on function public.interruptores_erp() from public, anon, authenticated, service_role;
grant execute on function public.interruptores_erp() to authenticated;

create function public.cambiar_interruptor_erp(p_interruptor text, p_habilitado boolean, p_motivo text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  d privado.control_devoluciones_parciales_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_ahora timestamptz := clock_timestamp();
  v_actual boolean;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración' using errcode = '42501';
  end if;
  if p_interruptor is null or p_interruptor not in
     ('adicionales_ot', 'devoluciones_parciales', 'devoluciones_taller', 'devoluciones_banco') then
    raise exception 'Interruptor desconocido' using errcode = '22023';
  end if;
  if p_habilitado is null then
    raise exception 'Indica si se habilita o se deshabilita' using errcode = '22023';
  end if;
  if length(v_motivo) not between 5 and 240 then
    raise exception 'Escribe el motivo del cambio (5 a 240 caracteres)' using errcode = '22023';
  end if;

  if p_interruptor = 'adicionales_ot' then
    select habilitado into v_actual from privado.control_adicionales_ot where unico for update;
    if v_actual is not distinct from p_habilitado then
      raise exception 'El interruptor ya está en ese estado' using errcode = '22023';
    end if;
    update privado.control_adicionales_ot
      set habilitado = p_habilitado, motivo = v_motivo, actualizado = v_ahora, actualizado_por = auth.uid()
      where unico;
    insert into privado.cambios_interruptores_erp(interruptor, habilitado, motivo, registrado, registrado_por)
      values (p_interruptor, p_habilitado, v_motivo, v_ahora, auth.uid());
    return public.interruptores_erp();
  end if;

  select * into d from privado.control_devoluciones_parciales_erp where unico for update;
  v_actual := case p_interruptor when 'devoluciones_parciales' then d.habilitado
    when 'devoluciones_taller' then d.taller_habilitado else d.banco_habilitado end;
  if v_actual is not distinct from p_habilitado then
    raise exception 'El interruptor ya está en ese estado' using errcode = '22023';
  end if;
  if p_interruptor <> 'devoluciones_parciales' and p_habilitado and not d.habilitado then
    raise exception 'Primero habilita las devoluciones parciales' using errcode = '22023';
  end if;

  if p_interruptor = 'devoluciones_parciales' then
    -- Apagar el interruptor general apaga también los de taller y banco, con su registro.
    if not p_habilitado then
      if d.taller_habilitado then
        insert into privado.cambios_interruptores_erp(interruptor, habilitado, motivo, registrado, registrado_por)
          values ('devoluciones_taller', false, v_motivo, v_ahora, auth.uid());
      end if;
      if d.banco_habilitado then
        insert into privado.cambios_interruptores_erp(interruptor, habilitado, motivo, registrado, registrado_por)
          values ('devoluciones_banco', false, v_motivo, v_ahora, auth.uid());
      end if;
    end if;
    update privado.control_devoluciones_parciales_erp
      set habilitado = p_habilitado,
          taller_habilitado = taller_habilitado and p_habilitado,
          banco_habilitado = banco_habilitado and p_habilitado,
          motivo = v_motivo, actualizado = v_ahora, actualizado_por = auth.uid()
      where unico;
  elsif p_interruptor = 'devoluciones_taller' then
    update privado.control_devoluciones_parciales_erp
      set taller_habilitado = p_habilitado, motivo = v_motivo, actualizado = v_ahora, actualizado_por = auth.uid()
      where unico;
  else
    update privado.control_devoluciones_parciales_erp
      set banco_habilitado = p_habilitado, motivo = v_motivo, actualizado = v_ahora, actualizado_por = auth.uid()
      where unico;
  end if;
  insert into privado.cambios_interruptores_erp(interruptor, habilitado, motivo, registrado, registrado_por)
    values (p_interruptor, p_habilitado, v_motivo, v_ahora, auth.uid());
  return public.interruptores_erp();
end $$;
revoke all on function public.cambiar_interruptor_erp(text, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.cambiar_interruptor_erp(text, boolean, text) to authenticated;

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
      ('20261218100000','interruptores_operativos');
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

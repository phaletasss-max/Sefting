-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207103600_operaciones_sin_conexion.sql … 20261207103600_operaciones_sin_conexion.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.documentos_orden_publica(text, inet)') is not null) then
    raise exception 'Falta una migración anterior (20261207103500_portal_documentos_cliente). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.sincronizar_operacion_erp(uuid, text, uuid, uuid, text, timestamptz)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207103600_operaciones_sin_conexion.sql
-- ---------------------------------------------------------------------

-- PT-30.2 · Operaciones del mecánico registradas sin señal.
--   · El celular guarda en una cola local (IndexedDB) el cronómetro (iniciar, pausar, terminar) y
--     las notas de avance con la hora en que ocurrieron, y las envía al volver la señal.
--   · sincronizar_operacion_erp aplica cada operación una sola vez (el id lo genera el celular):
--     si llega repetida responde «repetida» sin volver a aplicarla.
--   · Usa la hora real de la operación (hasta 48 horas atrás, nunca en el futuro) y respeta las
--     mismas reglas que el cronómetro en línea (PT-22.2). Si algo cambió mientras no había señal
--     (la tarea se terminó o anuló, la orden cambió de estado, el tiempo se cruza con otro ya
--     registrado), no aplica nada y responde «conflicto» con el motivo, que el celular muestra.
--   · Toda operación recibida queda registrada (aplicada o en conflicto) para auditoría.

create table privado.operaciones_sin_conexion (
  id uuid primary key,
  mecanico_id uuid not null references public.perfiles(id),
  tipo text not null check (tipo in ('iniciar', 'pausar', 'terminar', 'nota')),
  tarea_id uuid references public.ot_tareas(id),
  orden_id uuid references public.ordenes_trabajo(id),
  momento timestamptz not null,
  recibida timestamptz not null default clock_timestamp(),
  resultado text not null check (resultado in ('aplicada', 'conflicto')),
  mensaje text check (mensaje is null or length(mensaje) <= 300)
);
create index operaciones_sin_conexion_mecanico on privado.operaciones_sin_conexion (mecanico_id, recibida desc);
revoke all on privado.operaciones_sin_conexion from public, anon, authenticated, service_role;

create function public.sincronizar_operacion_erp(p_operacion uuid, p_tipo text, p_tarea uuid, p_orden uuid,
  p_texto text, p_momento timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_previa privado.operaciones_sin_conexion;
  v_momento timestamptz;
  v_tarea public.ot_tareas;
  v_estado text;
  v_activa text;
  v_ultimo timestamptz;
  v_nota text := btrim(coalesce(p_texto, ''));
  v_resultado text := 'aplicada';
  v_mensaje text;
  v_orden uuid := p_orden;
begin
  if coalesce(privado.rol_sistema(), '') <> 'mecanico' then
    raise exception 'Solo el mecánico sincroniza su trabajo' using errcode = '42501';
  end if;
  if p_operacion is null or p_tipo is null or p_tipo not in ('iniciar', 'pausar', 'terminar', 'nota')
     or p_momento is null then
    raise exception 'Operación inválida' using errcode = '22023';
  end if;
  -- Dos envíos de la misma operación (reintento o dos pestañas): se espera al primero.
  perform pg_advisory_xact_lock(hashtextextended(p_operacion::text, 0));
  select * into v_previa from privado.operaciones_sin_conexion where id = p_operacion;
  if found then
    if v_previa.mecanico_id <> auth.uid() then
      raise exception 'Operación inválida' using errcode = '22023';
    end if;
    return jsonb_build_object('resultado', 'repetida', 'mensaje', v_previa.mensaje);
  end if;
  if p_tipo = 'nota' then
    p_tarea := null;
  else
    select orden_id into v_orden from public.ot_tareas where id = p_tarea;
  end if;

  begin
    if p_momento > clock_timestamp() + interval '5 minutes' then
      raise exception 'La hora del celular está adelantada; corrígela y vuelve a registrar' using errcode = '22023';
    end if;
    if p_momento < clock_timestamp() - interval '48 hours' then
      raise exception 'Pasaron más de 48 horas sin señal; avisa al administrador para registrarlo' using errcode = '22023';
    end if;
    v_momento := least(p_momento, clock_timestamp());

    if p_tipo = 'nota' then
      if length(v_nota) not between 2 and 500 then
        raise exception 'Escribe una nota de 2 a 500 caracteres' using errcode = '22023';
      end if;
      perform 1 from public.ordenes_trabajo where id = p_orden;
      if not found or not privado.mecanico_de_ot(p_orden) then
        raise exception 'Ya no estás asignado a esta orden' using errcode = '42501';
      end if;
      perform privado.registrar_evento_ot(p_orden, 'nota', v_nota || ' (escrita sin señal el '
        || to_char(v_momento at time zone 'America/Lima', 'DD/MM HH24:MI') || ')');
    else
      select * into v_tarea from public.ot_tareas where id = p_tarea for update;
      if not found or not privado.mecanico_asignado(v_tarea.orden_id, auth.uid()) then
        raise exception 'Ya no estás asignado a esta tarea' using errcode = '42501';
      end if;
      if v_tarea.mecanico_id is not null and v_tarea.mecanico_id <> auth.uid() then
        raise exception 'La tarea está asignada a otro mecánico' using errcode = '22023';
      end if;
      if v_tarea.estado not in ('pendiente', 'en_curso') then
        raise exception 'La tarea ya estaba terminada o anulada' using errcode = '22023';
      end if;
      if v_momento < v_tarea.creada then
        raise exception 'La hora es anterior a la creación de la tarea' using errcode = '22023';
      end if;
      if p_tipo = 'iniciar' then
        select estado into v_estado from public.ordenes_trabajo where id = v_tarea.orden_id;
        if v_estado not in ('en_diagnostico', 'en_reparacion') then
          raise exception 'La orden ya no está en diagnóstico ni en reparación' using errcode = '22023';
        end if;
        select ta.descripcion into v_activa from public.ot_tiempos t join public.ot_tareas ta on ta.id = t.tarea_id
        where t.mecanico_id = auth.uid() and t.fin is null;
        if found then
          raise exception 'Ya había un cronómetro activo en «%»', v_activa using errcode = '22023';
        end if;
        select max(t.fin) into v_ultimo from public.ot_tiempos t where t.mecanico_id = auth.uid();
        if v_ultimo is not null and v_momento < v_ultimo then
          raise exception 'La hora se cruza con un tiempo ya registrado' using errcode = '22023';
        end if;
        insert into public.ot_tiempos (tarea_id, mecanico_id, inicio) values (p_tarea, auth.uid(), v_momento);
        update public.ot_tareas set estado = 'en_curso', mecanico_id = auth.uid() where id = p_tarea;
      elsif p_tipo = 'pausar' then
        update public.ot_tiempos set fin = v_momento, cerrado_por = 'pausa'
        where tarea_id = p_tarea and mecanico_id = auth.uid() and fin is null and inicio <= v_momento;
        if not found then
          raise exception 'El cronómetro ya no estaba activo (la orden cambió de estado o se pausó desde otro equipo)'
            using errcode = '22023';
        end if;
      else
        if exists (select 1 from public.ot_tiempos t where t.tarea_id = p_tarea and t.fin is null and t.inicio > v_momento) then
          raise exception 'La hora es anterior al inicio del cronómetro activo' using errcode = '22023';
        end if;
        update public.ot_tiempos set fin = v_momento, cerrado_por = 'terminada' where tarea_id = p_tarea and fin is null;
        update public.ot_tareas set estado = 'terminada', terminada = v_momento,
          mecanico_id = coalesce(mecanico_id, auth.uid())
        where id = p_tarea;
        perform privado.registrar_evento_ot(v_tarea.orden_id, 'nota', 'Tarea terminada: ' || v_tarea.descripcion
          || ' (registrada sin señal el ' || to_char(v_momento at time zone 'America/Lima', 'DD/MM HH24:MI') || ')');
      end if;
    end if;
  exception when sqlstate '22023' or sqlstate '42501' then
    v_resultado := 'conflicto';
    v_mensaje := left(sqlerrm, 300);
  end;

  insert into privado.operaciones_sin_conexion (id, mecanico_id, tipo, tarea_id, orden_id, momento, resultado, mensaje)
  values (p_operacion, auth.uid(), p_tipo,
    case when exists (select 1 from public.ot_tareas where id = p_tarea) then p_tarea end,
    case when exists (select 1 from public.ordenes_trabajo where id = v_orden) then v_orden end,
    p_momento, v_resultado, v_mensaje);
  return jsonb_build_object('resultado', v_resultado, 'mensaje', v_mensaje);
end $$;
revoke all on function public.sincronizar_operacion_erp(uuid, text, uuid, uuid, text, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.sincronizar_operacion_erp(uuid, text, uuid, uuid, text, timestamptz) to authenticated;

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
      ('20261207103600','operaciones_sin_conexion');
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

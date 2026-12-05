-- PT-22.3 · Reporte de productividad.
--   · Horas reales (cronómetro) contra estimadas (tiempo estándar) por mecánico, por mes (Lima) y por
--     servicio.
--   · Una tarea cuenta en el mes en que se terminó. Si varios mecánicos trabajaron en ella, su tiempo
--     estándar se reparte en proporción al tiempo real de cada uno. Las tareas terminadas sin tiempo
--     registrado se informan aparte y no entran en la eficiencia.
--   · Eficiencia = minutos estándar / minutos reales × 100 (más de 100 % es más rápido que el estándar).
--   · Costo de mano de obra = horas registradas en el mes × costo por hora, si administración lo
--     configura (alimenta la utilidad de PT-07).

alter table public.parametros_taller
  add column costo_hora_mano_obra numeric(12,2) check (costo_hora_mano_obra between 0 and 10000);

create function public.actualizar_costo_hora_taller(p_costo numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración configura el costo por hora' using errcode = '42501';
  end if;
  if p_costo is not null and (p_costo < 0 or p_costo > 10000 or scale(p_costo) > 2) then
    raise exception 'El costo por hora va de 0 a 10000 soles, con hasta 2 decimales' using errcode = '22023';
  end if;
  update public.parametros_taller set costo_hora_mano_obra = p_costo, actualizado = now(),
    actualizado_por = auth.uid() where unico;
end $$;

create function public.productividad_taller_erp(p_mes date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde timestamptz;
  v_hasta timestamptz;
  v_costo numeric;
  v_mecanicos jsonb;
  v_servicios jsonb;
  v_sin_tiempo integer;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración ve el reporte de productividad' using errcode = '42501';
  end if;
  if p_mes is null or p_mes < date '2020-01-01' or p_mes > (now() at time zone 'America/Lima')::date + 31 then
    raise exception 'Elige un mes válido' using errcode = '22023';
  end if;
  v_desde := date_trunc('month', p_mes)::timestamp at time zone 'America/Lima';
  v_hasta := (date_trunc('month', p_mes) + interval '1 month')::timestamp at time zone 'America/Lima';
  select costo_hora_mano_obra into v_costo from public.parametros_taller where unico;

  with tramos as (
    select t.tarea_id, t.mecanico_id, t.inicio,
      extract(epoch from coalesce(t.fin, now()) - t.inicio) / 60.0 as minutos
    from public.ot_tiempos t
  ),
  terminadas as (
    select ta.id, ta.minutos_estandar, ta.producto_id, ta.descripcion
    from public.ot_tareas ta
    where ta.estado = 'terminada' and ta.terminada >= v_desde and ta.terminada < v_hasta
  ),
  reales as (
    select tr.tarea_id, tr.mecanico_id, sum(tr.minutos) as minutos
    from tramos tr join terminadas te on te.id = tr.tarea_id
    group by tr.tarea_id, tr.mecanico_id
  ),
  totales as (
    select tarea_id, sum(minutos) as minutos from reales group by tarea_id having sum(minutos) > 0
  ),
  reparto as (
    select r.mecanico_id, r.tarea_id, r.minutos as reales,
      te.minutos_estandar * r.minutos / tot.minutos as estandar
    from reales r join totales tot on tot.tarea_id = r.tarea_id join terminadas te on te.id = r.tarea_id
  ),
  registrados as (
    select mecanico_id, sum(minutos) as minutos from tramos
    where inicio >= v_desde and inicio < v_hasta group by mecanico_id
  ),
  por_mecanico as (
    select coalesce(re.mecanico_id, rg.mecanico_id) as mecanico_id,
      coalesce(rg.minutos, 0) as registrados,
      coalesce(re.tareas, 0) as tareas,
      coalesce(re.estandar, 0) as estandar,
      coalesce(re.reales, 0) as reales
    from (select mecanico_id, count(*) as tareas, sum(estandar) as estandar, sum(reales) as reales
          from reparto group by mecanico_id) re
    full join registrados rg on rg.mecanico_id = re.mecanico_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'mecanico_id', pm.mecanico_id,
      'nombre', coalesce(p.nombre, 'Mecánico'),
      'horas_registradas', round(pm.registrados / 60.0, 2),
      'tareas', pm.tareas,
      'horas_estandar', round(pm.estandar / 60.0, 2),
      'horas_reales', round(pm.reales / 60.0, 2),
      'eficiencia', case when pm.reales > 0 then round(pm.estandar / pm.reales * 100, 1) end,
      'costo', case when v_costo is not null then round(pm.registrados / 60.0 * v_costo, 2) end
    ) order by coalesce(p.nombre, ''), pm.mecanico_id), '[]'::jsonb)
  into v_mecanicos
  from por_mecanico pm left join public.perfiles p on p.id = pm.mecanico_id;

  with tramos as (
    select t.tarea_id, extract(epoch from coalesce(t.fin, now()) - t.inicio) / 60.0 as minutos
    from public.ot_tiempos t
  ),
  terminadas as (
    select ta.id, ta.minutos_estandar, ta.producto_id,
      coalesce((select sum(tr.minutos) from tramos tr where tr.tarea_id = ta.id), 0) as reales
    from public.ot_tareas ta
    where ta.estado = 'terminada' and ta.terminada >= v_desde and ta.terminada < v_hasta
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'producto_id', s.producto_id,
      'servicio', s.servicio,
      'tareas', s.tareas,
      'horas_estandar', round(s.estandar / 60.0, 2),
      'horas_reales', round(s.reales / 60.0, 2),
      'eficiencia', case when s.reales > 0 then round(s.estandar / s.reales * 100, 1) end
    ) order by s.servicio) filter (where s.tareas > 0), '[]'::jsonb),
    coalesce(sum(s.sin_tiempo), 0)
  into v_servicios, v_sin_tiempo
  from (
    select te.producto_id, coalesce(pr.nombre, 'Tareas libres (sin servicio)') as servicio,
      count(*) filter (where te.reales > 0) as tareas,
      coalesce(sum(te.minutos_estandar) filter (where te.reales > 0), 0) as estandar,
      coalesce(sum(te.reales), 0) as reales,
      count(*) filter (where te.reales = 0) as sin_tiempo
    from terminadas te left join public.productos pr on pr.legacy_id = te.producto_id
    group by te.producto_id, pr.nombre
  ) s;

  return jsonb_build_object(
    'mes', to_char(date_trunc('month', p_mes), 'YYYY-MM'),
    'costo_hora', v_costo,
    'mecanicos', v_mecanicos,
    'servicios', v_servicios,
    'tareas_sin_tiempo', v_sin_tiempo
  );
end $$;

revoke all on function public.actualizar_costo_hora_taller(numeric), public.productividad_taller_erp(date)
  from public, anon, service_role;
grant execute on function public.actualizar_costo_hora_taller(numeric), public.productividad_taller_erp(date)
  to authenticated;

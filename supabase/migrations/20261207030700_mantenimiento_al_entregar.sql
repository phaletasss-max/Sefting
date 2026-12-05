-- PT-17.1 · Programar el siguiente mantenimiento al entregar el vehículo.
--   · intervalos_mantenimiento: catálogo de servicios con su intervalo por kilometraje y/o meses
--     (lo administra el admin). Trae solo el caso del PT: cambio de aceite cada 5 000 km; los
--     demás intervalos los define el taller.
--   · propuesta_mantenimiento(visita) busca la palabra clave de cada intervalo activo en el
--     trabajo de la visita (orden de trabajo y líneas de sus cotizaciones aprobadas o
--     convertidas) y propone el siguiente mantenimiento por kilometraje y fecha.
--   · entregar_visita_evidencia (propia de PT-16) acepta «mantenimiento»: {detalle, proximo_km,
--     proxima_fecha} y lo programa en la misma transacción de la entrega.

create table public.intervalos_mantenimiento (
  id uuid primary key default gen_random_uuid(),
  servicio text not null check (length(servicio) between 2 and 80),
  palabra_clave text not null check (palabra_clave ~ '^[a-z0-9ñ ]{3,40}$'),
  km integer check (km between 100 and 200000),
  meses integer check (meses between 1 and 60),
  activo boolean not null default true,
  actualizado timestamptz not null default now(),
  check (km is not null or meses is not null)
);
create unique index intervalos_mantenimiento_clave on public.intervalos_mantenimiento(palabra_clave) where activo;

alter table public.intervalos_mantenimiento enable row level security;
revoke all on public.intervalos_mantenimiento from public, anon, authenticated, service_role;
grant select on public.intervalos_mantenimiento to authenticated;
create policy intervalos_mantenimiento_lectura on public.intervalos_mantenimiento for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_intervalos_mantenimiento after insert or update or delete on public.intervalos_mantenimiento
  for each row execute function privado.registrar_auditoria();

insert into public.intervalos_mantenimiento (servicio, palabra_clave, km) values ('Cambio de aceite', 'aceite', 5000);

create function privado.texto_busqueda(p text) returns text
language sql immutable set search_path = '' as $$
  select translate(lower(coalesce(p, '')), 'áéíóúü', 'aeiouu');
$$;
revoke all on function privado.texto_busqueda(text) from public, anon, authenticated, service_role;

-- Crea (p_id null) o corrige un intervalo; desactivarlo lo saca de las propuestas sin borrarlo.
create function public.guardar_intervalo_mantenimiento(
  p_id uuid, p_servicio text, p_palabra_clave text, p_km integer, p_meses integer, p_activo boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_servicio text := btrim(coalesce(p_servicio, ''));
  v_clave text := privado.texto_busqueda(btrim(coalesce(p_palabra_clave, '')));
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_servicio) not between 2 and 80 then
    raise exception 'Escribe el nombre del servicio (2 a 80 caracteres)' using errcode = '22023';
  end if;
  if v_clave !~ '^[a-z0-9ñ ]{3,40}$' then
    raise exception 'La palabra clave debe tener de 3 a 40 letras o números' using errcode = '22023';
  end if;
  if p_km is null and p_meses is null then
    raise exception 'Indica el intervalo en kilómetros, en meses o ambos' using errcode = '22023';
  end if;
  if p_km is not null and p_km not between 100 and 200000 then
    raise exception 'El intervalo en kilómetros debe estar entre 100 y 200 000' using errcode = '22023';
  end if;
  if p_meses is not null and p_meses not between 1 and 60 then
    raise exception 'El intervalo en meses debe estar entre 1 y 60' using errcode = '22023';
  end if;
  if coalesce(p_activo, true) and exists (
    select 1 from public.intervalos_mantenimiento
    where activo and palabra_clave = v_clave and id is distinct from p_id
  ) then
    raise exception 'Ya hay un intervalo activo con la palabra clave «%»', v_clave using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.intervalos_mantenimiento (servicio, palabra_clave, km, meses, activo)
    values (v_servicio, v_clave, p_km, p_meses, coalesce(p_activo, true))
    returning id into v_id;
  else
    update public.intervalos_mantenimiento
      set servicio = v_servicio, palabra_clave = v_clave, km = p_km, meses = p_meses,
        activo = coalesce(p_activo, true), actualizado = now()
      where id = p_id
      returning id into v_id;
    if v_id is null then
      raise exception 'Intervalo no encontrado' using errcode = '22023';
    end if;
  end if;
  return v_id;
end $$;

-- {detalle, intervalo_km, meses, proximo_km, proxima_fecha} o null si ningún intervalo aplica.
create function public.propuesta_mantenimiento(p_visita uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_texto text;
  v_km integer;
  v_meses integer;
  v_detalle text;
  v_base integer;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_visita from public.visitas where id = p_visita;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  select privado.texto_busqueda(concat_ws(' ',
      (select o.descripcion from public.ordenes_trabajo o where o.visita_id = p_visita),
      (select string_agg(l.descripcion, ' ')
         from public.cotizaciones_erp c join public.cotizacion_lineas_erp l on l.cotizacion_id = c.id
        where c.visita_id = p_visita and c.estado in ('aprobada', 'convertida'))))
    into v_texto;
  select string_agg(i.servicio, ', ' order by i.servicio), min(i.km), min(i.meses)
    into v_detalle, v_km, v_meses
  from public.intervalos_mantenimiento i
  where i.activo and v_texto like '%' || i.palabra_clave || '%';
  if v_detalle is null then
    return null;
  end if;
  select greatest(v.kilometraje, v_visita.kilometraje) into v_base
    from public.vehiculos v where v.id = v_visita.vehiculo_id;
  return jsonb_build_object(
    'detalle', v_detalle,
    'intervalo_km', v_km,
    'meses', v_meses,
    'proximo_km', v_base + v_km,
    'proxima_fecha', case when v_meses is not null
      then ((now() at time zone 'America/Lima')::date + make_interval(months => v_meses))::date end
  );
end $$;

-- Igual que en 20261207030200, más el mantenimiento opcional que se programa al entregar.
create or replace function public.entregar_visita_evidencia(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_visita uuid;
  v_acta uuid;
  v_vehiculo public.vehiculos;
  v_mant jsonb := p->'mantenimiento';
  v_detalle text;
  v_km integer;
  v_fecha date;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or coalesce(p->>'id', '') !~ '^[0-9a-f-]{36}$' then
    raise exception 'Datos de la entrega inválidos' using errcode = '22023';
  end if;
  if v_mant is not null and jsonb_typeof(v_mant) not in ('object', 'null') then
    raise exception 'Datos del siguiente mantenimiento inválidos' using errcode = '22023';
  end if;
  v_visita := (p->>'id')::uuid;
  perform public.avanzar_visita((p - 'fotos' - 'firmas' - 'mantenimiento') || jsonb_build_object('estado', 'entregado'));
  if coalesce(p->'fotos', '[]'::jsonb) <> '[]'::jsonb then
    perform privado.registrar_fotos(v_visita, 'salida', p->'fotos', false);
  end if;
  if coalesce(p->'firmas', '[]'::jsonb) <> '[]'::jsonb then
    select a.id into strict v_acta from public.actas a where a.visita_id = v_visita and a.tipo = 'salida';
    perform privado.registrar_firmas(v_acta, p->'firmas');
  end if;

  if jsonb_typeof(v_mant) = 'object' then
    v_detalle := btrim(coalesce(v_mant->>'detalle', ''));
    if length(v_detalle) not between 2 and 1000 then
      raise exception 'Describe el siguiente mantenimiento' using errcode = '22023';
    end if;
    if coalesce(v_mant->>'proximo_km', '') !~ '^[0-9]{0,7}$' then
      raise exception 'Kilometraje del siguiente mantenimiento inválido' using errcode = '22023';
    end if;
    if coalesce(v_mant->>'proxima_fecha', '') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$' then
      raise exception 'Fecha del siguiente mantenimiento inválida' using errcode = '22023';
    end if;
    v_km := nullif(v_mant->>'proximo_km', '')::integer;
    v_fecha := nullif(v_mant->>'proxima_fecha', '')::date;
    if v_km is null and v_fecha is null then
      raise exception 'Indica el kilometraje o la fecha del siguiente mantenimiento' using errcode = '22023';
    end if;
    select v.* into v_vehiculo from public.vehiculos v join public.visitas x on x.vehiculo_id = v.id
      where x.id = v_visita;
    if v_km is not null and v_km <= v_vehiculo.kilometraje then
      raise exception 'El kilometraje del siguiente mantenimiento debe ser mayor al de salida (% km)',
        v_vehiculo.kilometraje using errcode = '22023';
    end if;
    if v_fecha is not null and v_fecha <= (now() at time zone 'America/Lima')::date then
      raise exception 'La fecha del siguiente mantenimiento debe ser posterior a hoy' using errcode = '22023';
    end if;
    perform public.programar_mantenimiento_vehiculo(v_vehiculo.id, v_visita, v_detalle, v_km, v_fecha);
  end if;
end $$;

revoke all on function public.guardar_intervalo_mantenimiento(uuid, text, text, integer, integer, boolean),
  public.propuesta_mantenimiento(uuid), public.entregar_visita_evidencia(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_intervalo_mantenimiento(uuid, text, text, integer, integer, boolean),
  public.propuesta_mantenimiento(uuid), public.entregar_visita_evidencia(jsonb)
  to authenticated;

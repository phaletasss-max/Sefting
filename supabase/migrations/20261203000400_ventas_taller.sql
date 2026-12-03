create table public.ventas_taller (
  id uuid primary key default gen_random_uuid(),
  numero bigint generated always as identity unique,
  cotizacion_id uuid not null unique references public.cotizaciones(id),
  visita_id uuid not null unique references public.visitas(id),
  cliente text not null,
  documento text,
  placa text not null,
  subtotal numeric(12,2) not null check (subtotal > 0),
  igv numeric(12,2) not null check (igv >= 0),
  total numeric(12,2) generated always as (subtotal + igv) stored,
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id)
);

create table public.ventas_taller_items (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references public.ventas_taller(id),
  orden int not null,
  tipo text not null check (tipo in ('servicio','repuesto')),
  descripcion text not null check (length(btrim(descripcion)) between 2 and 1000),
  cantidad numeric(8,3) not null check (cantidad > 0),
  precio_unitario numeric(12,2) not null check (precio_unitario >= 0),
  subtotal numeric(12,2) generated always as (round(cantidad * precio_unitario, 2)) stored,
  unique (venta_id, orden)
);

create table public.ventas_taller_cobros (
  id uuid primary key,
  venta_id uuid not null references public.ventas_taller(id),
  importe numeric(12,2) not null check (importe > 0),
  medio text not null check (medio in ('efectivo','tarjeta','transferencia','billetera')),
  referencia text check (length(referencia) <= 100),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);

create index ventas_taller_registrada on public.ventas_taller (registrada desc);
create index ventas_taller_cobros_venta on public.ventas_taller_cobros (venta_id, registrado);
create index ventas_taller_cobros_fecha on public.ventas_taller_cobros (registrado);

do $$
declare tabla text;
begin
  foreach tabla in array array['ventas_taller','ventas_taller_items','ventas_taller_cobros'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create policy lectura_ventas_taller on public.%I for select to authenticated using ((select privado.rol_sistema()) in (''admin'',''vendedor'',''caja''))', tabla);
    execute format('create trigger auditoria_ventas_taller after insert on public.%I for each row execute function privado.registrar_auditoria()', tabla);
  end loop;
end $$;

create view public.resumen_ventas_taller with (security_invoker = true) as
select v.*, c.cobrado, v.total - c.cobrado as saldo
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(importe), 0) as cobrado
  from public.ventas_taller_cobros where venta_id = v.id
) c;
revoke all on public.resumen_ventas_taller from public, anon, authenticated, service_role;
grant select on public.resumen_ventas_taller to authenticated;

create view public.cotizaciones_para_venta with (security_invoker = true) as
select q.visita_id, q.descripcion, q.subtotal, q.igv, q.total, q.creada,
  v.placa, c.nombre as cliente
from public.cotizaciones q
join public.visitas vi on vi.id = q.visita_id
join public.vehiculos v on v.id = vi.vehiculo_id
join public.clientes c on c.id = vi.cliente_id
where vi.estado in ('aprobado','en_proceso','listo','entregado') and q.subtotal > 0
  and not exists (select 1 from public.ventas_taller vt where vt.visita_id = vi.id);
revoke all on public.cotizaciones_para_venta from public, anon, authenticated, service_role;
grant select on public.cotizaciones_para_venta to authenticated;

create function public.crear_venta_taller(p_visita uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_item jsonb;
  v_posicion bigint;
  v_subtotal numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  select * into strict v_visita from public.visitas where id = p_visita for update;
  select id into v_venta from public.ventas_taller where visita_id = p_visita;
  if found then return v_venta; end if;

  if v_visita.estado not in ('aprobado','en_proceso','listo','entregado') then
    raise exception 'La cotización requiere aprobación' using errcode = '22023';
  end if;
  select * into strict v_cotizacion from public.cotizaciones where visita_id = p_visita for share;
  if v_cotizacion.subtotal <= 0 then
    raise exception 'La cotización requiere un importe positivo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Detalle de venta inválido' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;

  insert into public.ventas_taller (cotizacion_id, visita_id, cliente, documento, placa, subtotal, igv, registrada_por)
  select v_cotizacion.id, p_visita, c.nombre, c.documento, v.placa, v_cotizacion.subtotal, v_cotizacion.igv, auth.uid()
  from public.vehiculos v join public.clientes c on c.id = v.cliente_id
  where v.id = v_visita.vehiculo_id and c.id = v_visita.cliente_id
  returning id into strict v_venta;

  for v_item, v_posicion in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if coalesce(v_item->>'tipo', '') not in ('servicio','repuesto')
      or coalesce(length(btrim(v_item->>'descripcion')), 0) not between 2 and 1000
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_item->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'Detalle de venta inválido' using errcode = '22023';
    end if;
    insert into public.ventas_taller_items (venta_id, orden, tipo, descripcion, cantidad, precio_unitario)
    values (v_venta, v_posicion::int, v_item->>'tipo', btrim(v_item->>'descripcion'),
      (v_item->>'cantidad')::numeric, (v_item->>'precio')::numeric);
  end loop;

  select sum(subtotal) into v_subtotal from public.ventas_taller_items where venta_id = v_venta;
  if v_subtotal <> v_cotizacion.subtotal then
    raise exception 'El detalle debe sumar el subtotal aprobado' using errcode = '22023';
  end if;
  return v_venta;
end $$;

create function public.registrar_cobro_taller(
  p_id uuid, p_venta uuid, p_importe numeric, p_medio text, p_referencia text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
  v_pagado numeric;
  v_cobro public.ventas_taller_cobros;
  v_referencia text := nullif(btrim(p_referencia), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  if p_id is null or p_importe is null or p_importe <= 0 or scale(p_importe) > 2
    or coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera')
    or length(v_referencia) > 100 then
    raise exception 'Cobro inválido' using errcode = '22023';
  end if;

  select total into strict v_total from public.ventas_taller where id = p_venta for update;
  select * into v_cobro from public.ventas_taller_cobros where id = p_id;
  if found then
    if v_cobro.venta_id = p_venta and v_cobro.importe = p_importe and v_cobro.medio = p_medio
      and v_cobro.registrado_por = auth.uid()
      and v_cobro.referencia is not distinct from v_referencia then
      return p_id;
    end if;
    raise exception 'El identificador ya corresponde a otro cobro' using errcode = '22023';
  end if;

  select coalesce(sum(importe), 0) into v_pagado from public.ventas_taller_cobros where venta_id = p_venta;
  if p_importe > v_total - v_pagado then
    raise exception 'El cobro excede el saldo' using errcode = '22023';
  end if;
  insert into public.ventas_taller_cobros (id, venta_id, importe, medio, referencia, registrado_por)
  values (p_id, p_venta, p_importe, p_medio, v_referencia, auth.uid());
  return p_id;
end $$;

create function public.indicadores_ventas_taller() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_mes timestamp := date_trunc('month', now() at time zone 'America/Lima');
  v_desde timestamptz := v_mes at time zone 'America/Lima';
  v_hasta timestamptz := (v_mes + interval '1 month') at time zone 'America/Lima';
  v_anterior timestamptz := (v_mes - interval '1 month') at time zone 'America/Lima';
  v_anio timestamptz := date_trunc('year', v_mes) at time zone 'America/Lima';
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (select jsonb_build_object(
    'ventas_mes', coalesce(sum(v.total) filter (where v.registrada >= v_desde and v.registrada < v_hasta), 0),
    'ventas_mes_anterior', coalesce(sum(v.total) filter (where v.registrada >= v_anterior and v.registrada < v_desde), 0),
    'ventas_anio', coalesce(sum(v.total) filter (where v.registrada >= v_anio and v.registrada < v_hasta), 0),
    'cobros_mes', (select coalesce(sum(importe), 0) from public.ventas_taller_cobros where registrado >= v_desde and registrado < v_hasta),
    'saldo_pendiente', coalesce(sum(v.total), 0) - (select coalesce(sum(importe), 0) from public.ventas_taller_cobros)
  ) from public.ventas_taller v);
end $$;

revoke all on function public.crear_venta_taller(uuid,jsonb),
  public.registrar_cobro_taller(uuid,uuid,numeric,text,text), public.indicadores_ventas_taller()
  from public, anon, authenticated, service_role;
grant execute on function public.crear_venta_taller(uuid,jsonb),
  public.registrar_cobro_taller(uuid,uuid,numeric,text,text), public.indicadores_ventas_taller()
  to authenticated;

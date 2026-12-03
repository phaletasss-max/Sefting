create table public.devoluciones_mostrador (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null unique references public.ventas_taller(id),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  importe numeric(12,2) not null check (importe > 0),
  movimiento_caja_id uuid unique references public.caja_movimientos(id),
  registrada timestamptz not null,
  registrada_por uuid not null references public.perfiles(id)
);

create table public.devoluciones_mostrador_cobros (
  id uuid primary key default gen_random_uuid(),
  devolucion_id uuid not null references public.devoluciones_mostrador(id),
  cobro_id uuid not null unique references public.ventas_taller_cobros(id),
  medio text not null check (medio in ('efectivo','tarjeta','transferencia','billetera')),
  importe numeric(12,2) not null check (importe > 0),
  referencia text check (
    (medio = 'efectivo' and referencia is null)
    or (medio <> 'efectivo' and referencia is not null and length(btrim(referencia)) between 1 and 100)
  )
);

create index devoluciones_mostrador_fecha on public.devoluciones_mostrador (registrada);
create index devoluciones_mostrador_cobros_devolucion on public.devoluciones_mostrador_cobros (devolucion_id);

do $$
declare tabla text;
begin
  foreach tabla in array array['devoluciones_mostrador','devoluciones_mostrador_cobros'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create policy lectura_devoluciones_mostrador on public.%I for select to authenticated using ((select privado.rol_sistema()) in (''admin'',''vendedor'',''caja''))', tabla);
    execute format('create trigger auditoria_devoluciones_mostrador after insert on public.%I for each row execute function privado.registrar_auditoria()', tabla);
  end loop;
end $$;

create function public.devolver_venta_mostrador(p_venta uuid, p_motivo text, p_referencias jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_devolucion public.devoluciones_mostrador;
  v_detalle public.ventas_taller_items;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fecha timestamptz;
  v_total numeric;
  v_efectivo numeric;
  v_cobros bigint;
  v_turno uuid;
  v_movimiento uuid;
  v_referencias jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 or jsonb_typeof(p_referencias) is distinct from 'object' then
    raise exception 'Motivo o referencias de devolución inválidos' using errcode = '22023';
  end if;

  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.solicitud_mostrador is null then
    raise exception 'La venta debe ser de mostrador' using errcode = '22023';
  end if;

  select count(*), coalesce(sum(importe), 0), coalesce(sum(importe) filter (where medio = 'efectivo'), 0)
  into v_cobros, v_total, v_efectivo
  from public.ventas_taller_cobros where venta_id = p_venta;
  if v_cobros = 0 then
    raise exception 'La venta no tiene cobros para devolver' using errcode = '22023';
  end if;
  if (select count(*) from jsonb_object_keys(p_referencias)) <> v_cobros or exists (
    select 1 from public.ventas_taller_cobros c where c.venta_id = p_venta and (
      not (p_referencias ? c.id::text)
      or (c.medio = 'efectivo' and (p_referencias -> c.id::text) is distinct from 'null'::jsonb)
      or (c.medio <> 'efectivo' and (
        jsonb_typeof(p_referencias -> c.id::text) is distinct from 'string'
        or length(btrim(p_referencias ->> c.id::text)) not between 1 and 100
      ))
    )
  ) then
    raise exception 'Revisa los cobros y sus referencias de devolución' using errcode = '22023';
  end if;

  select * into v_devolucion from public.devoluciones_mostrador where venta_id = p_venta;
  if found then
    select jsonb_object_agg(d.cobro_id::text, d.referencia) into v_referencias
    from public.devoluciones_mostrador_cobros d where d.devolucion_id = v_devolucion.id;
    if v_devolucion.registrada_por = auth.uid() and v_devolucion.motivo = v_motivo and v_referencias = (
      select jsonb_object_agg(clave, btrim(valor)) from jsonb_each_text(p_referencias) t(clave, valor)
    ) then
      return v_devolucion.id;
    end if;
    raise exception 'La venta ya tiene una devolución registrada' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;

  if v_efectivo > 0 then
    perform privado.bloquear_caja(auth.uid());
    select id into v_turno from public.caja_turnos where operador_id = auth.uid() and cerrada is null;
    if not found then
      raise exception 'Abre un turno de caja para devolver efectivo' using errcode = '22023';
    end if;
    v_movimiento := public.registrar_movimiento_caja(
      gen_random_uuid(), v_turno, 'retiro', v_efectivo, 'Devolución NV-' || v_venta.numero
    );
  end if;

  v_fecha := clock_timestamp();
  insert into public.devoluciones_mostrador (venta_id, motivo, importe, movimiento_caja_id, registrada, registrada_por)
  values (p_venta, v_motivo, v_total, v_movimiento, v_fecha, auth.uid()) returning * into v_devolucion;
  insert into public.devoluciones_mostrador_cobros (devolucion_id, cobro_id, medio, importe, referencia)
  select v_devolucion.id, c.id, c.medio, c.importe, btrim(p_referencias ->> c.id::text)
  from public.ventas_taller_cobros c where c.venta_id = p_venta;

  for v_detalle in select * from public.ventas_taller_items where venta_id = p_venta
    order by producto_id collate "C", almacen collate "C", orden loop
    perform privado.mover_stock_erp(v_detalle.producto_id, v_detalle.almacen, v_detalle.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = v_fecha, anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_venta;
  return v_devolucion.id;
end $$;

revoke all on function public.devolver_venta_mostrador(uuid,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.devolver_venta_mostrador(uuid,text,jsonb) to authenticated;

create or replace view public.resumen_ventas_taller with (security_invoker = true) as
select v.id, v.numero, v.cotizacion_id, v.visita_id, v.cliente, v.documento, v.placa,
  v.subtotal, v.igv, v.total, v.registrada, v.registrada_por,
  c.cobrado - coalesce(d.importe, 0) as cobrado,
  case when v.anulada is null then v.total - c.cobrado else 0 end as saldo,
  v.anulada, v.motivo_anulacion, c.cobrado as cobrado_bruto,
  coalesce(d.importe, 0) as devuelto, d.id as devolucion_id
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(importe), 0) as cobrado from public.ventas_taller_cobros where venta_id = v.id
) c
left join public.devoluciones_mostrador d on d.venta_id = v.id;

create or replace function public.indicadores_ventas_taller() returns jsonb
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
    'ventas_mes', coalesce(sum(v.total) filter (where v.registrada >= v_desde and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_desde and v.anulada < v_hasta), 0),
    'ventas_mes_anterior', coalesce(sum(v.total) filter (where v.registrada >= v_anterior and v.registrada < v_desde), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anterior and v.anulada < v_desde), 0),
    'ventas_anio', coalesce(sum(v.total) filter (where v.registrada >= v_anio and v.registrada < v_hasta), 0)
      - coalesce(sum(v.total) filter (where v.anulada >= v_anio and v.anulada < v_hasta), 0),
    'cobros_mes', (select coalesce(sum(importe), 0) from public.ventas_taller_cobros where registrado >= v_desde and registrado < v_hasta)
      - (select coalesce(sum(importe), 0) from public.devoluciones_mostrador where registrada >= v_desde and registrada < v_hasta),
    'saldo_pendiente', coalesce(sum(v.total) filter (where v.anulada is null), 0)
      - (select coalesce(sum(c.importe), 0) from public.ventas_taller_cobros c
        join public.ventas_taller s on s.id = c.venta_id where s.anulada is null)
  ) from public.ventas_taller v);
end $$;

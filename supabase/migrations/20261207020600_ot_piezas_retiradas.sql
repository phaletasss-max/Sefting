-- PT-23.2 · Piezas retiradas del vehículo.
--   · ot_piezas_retiradas: descripción, cantidad, unidad y si el cliente se las lleva. El acta de
--     salida las lista. Una pieza mal registrada se anula con motivo (nada se borra).
--   · Registran administración, ventas y los mecánicos asignados a la orden, mientras el
--     vehículo siga en el taller. Cada registro y anulación queda en la línea de tiempo.
--   · No mueve inventario: el consumo de repuestos con stock es PT-04.

create table public.ot_piezas_retiradas (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  descripcion text not null check (length(btrim(descripcion)) between 2 and 240),
  cantidad numeric(8,3) not null check (cantidad > 0 and cantidad <= 9999),
  unidad text not null default 'unidad' check (length(btrim(unidad)) between 1 and 12),
  cliente_se_lleva boolean not null,
  observacion text check (observacion is null or length(observacion) between 1 and 300),
  registrada timestamptz not null default now(),
  registrada_por uuid references public.perfiles(id),
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text,
  check ((anulada is null) = (motivo_anulacion is null)),
  check (motivo_anulacion is null or length(motivo_anulacion) between 3 and 240)
);
create index ot_piezas_retiradas_orden on public.ot_piezas_retiradas (orden_id, registrada);

alter table public.ot_piezas_retiradas enable row level security;
revoke all on public.ot_piezas_retiradas from public, anon, authenticated, service_role;
grant select on public.ot_piezas_retiradas to authenticated;
create policy ot_piezas_retiradas_lectura on public.ot_piezas_retiradas for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(orden_id))
);
create trigger auditoria_ot_piezas_retiradas after insert or update or delete on public.ot_piezas_retiradas
  for each row execute function privado.registrar_auditoria();

create function public.registrar_pieza_retirada(p_orden uuid, p_descripcion text, p_cantidad numeric,
  p_unidad text, p_cliente_se_lleva boolean, p_observacion text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
  v_unidad text := coalesce(nullif(btrim(coalesce(p_unidad, '')), ''), 'unidad');
  v_observacion text := nullif(btrim(coalesce(p_observacion, '')), '');
  v_id uuid;
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_descripcion) not between 2 and 240 or length(v_unidad) > 12 or length(v_observacion) > 300
     or p_cantidad is null or p_cantidad <= 0 or p_cantidad > 9999 or scale(p_cantidad) > 3
     or p_cliente_se_lleva is null then
    raise exception 'Revisa la descripción, la cantidad, la unidad y si el cliente se lleva la pieza'
      using errcode = '22023';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_rol = 'mecanico' and not privado.mecanico_de_ot(p_orden) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_orden.estado in ('entregado', 'cancelado')
     or exists (select 1 from public.visitas v where v.id = v_orden.visita_id and v.salida is not null) then
    raise exception 'La orden % ya no admite piezas retiradas', v_orden.codigo using errcode = '22023';
  end if;
  if (select count(*) from public.ot_piezas_retiradas where orden_id = p_orden and anulada is null) >= 50 then
    raise exception 'Registra hasta 50 piezas retiradas por orden' using errcode = '22023';
  end if;
  insert into public.ot_piezas_retiradas (orden_id, descripcion, cantidad, unidad, cliente_se_lleva, observacion,
    registrada_por)
  values (p_orden, v_descripcion, p_cantidad, v_unidad, p_cliente_se_lleva, v_observacion, auth.uid())
  returning id into v_id;
  perform privado.registrar_evento_ot(p_orden, 'nota', 'Pieza retirada: ' || trim_scale(p_cantidad)::text
    || ' ' || v_unidad || ' · ' || v_descripcion
    || case when p_cliente_se_lleva then ' (el cliente se la lleva)' else ' (queda en el taller)' end);
  return v_id;
end $$;

create function public.anular_pieza_retirada(p_pieza uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_pieza public.ot_piezas_retiradas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_pieza from public.ot_piezas_retiradas where id = p_pieza for update;
  if not found or v_pieza.anulada is not null then
    raise exception 'Pieza no encontrada o ya anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
             where o.id = v_pieza.orden_id and v.salida is not null) then
    raise exception 'El vehículo ya salió: la pieza figura en el acta de salida' using errcode = '22023';
  end if;
  update public.ot_piezas_retiradas set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_pieza;
  perform privado.registrar_evento_ot(v_pieza.orden_id, 'nota',
    'Pieza retirada anulada: ' || v_pieza.descripcion || ' · ' || v_motivo);
end $$;

revoke all on function public.registrar_pieza_retirada(uuid, text, numeric, text, boolean, text),
  public.anular_pieza_retirada(uuid, text) from public, anon, service_role;
grant execute on function public.registrar_pieza_retirada(uuid, text, numeric, text, boolean, text),
  public.anular_pieza_retirada(uuid, text) to authenticated;

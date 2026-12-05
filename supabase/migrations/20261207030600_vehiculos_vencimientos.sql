-- PT-27.5 · Vencimiento del SOAT y de la revisión técnica en el vehículo.
--   · actualizar_vencimientos_vehiculo registra ambas fechas desde la ficha (admin y vendedor).
--   · alertas_vehiculos junta, para el tablero del taller, los SOAT y revisiones técnicas que
--     vencen dentro de p_dias (o ya vencieron) con los mantenimientos programados que tocan en
--     ese plazo por fecha o que ya llegaron a su kilometraje.

alter table public.vehiculos
  add column soat_vence date,
  add column revision_tecnica_vence date,
  add constraint vehiculos_vencimientos check (
    (soat_vence is null or soat_vence between date '2000-01-01' and date '2100-12-31')
    and (revision_tecnica_vence is null or revision_tecnica_vence between date '2000-01-01' and date '2100-12-31')
  );
create index vehiculos_soat_vence_idx on public.vehiculos(soat_vence) where soat_vence is not null;
create index vehiculos_revision_vence_idx on public.vehiculos(revision_tecnica_vence)
  where revision_tecnica_vence is not null;

create function public.actualizar_vencimientos_vehiculo(p_id uuid, p_soat date, p_revision date)
returns void language plpgsql security definer set search_path = '' as $$
declare v_limite date := (now() at time zone 'America/Lima')::date + 1100;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vehiculos where id = p_id) then
    raise exception 'Vehículo no encontrado' using errcode = '22023';
  end if;
  if p_soat is not null and (not isfinite(p_soat) or p_soat < date '2000-01-01' or p_soat > v_limite) then
    raise exception 'La fecha de vencimiento del SOAT no es válida' using errcode = '22023';
  end if;
  if p_revision is not null and (not isfinite(p_revision) or p_revision < date '2000-01-01' or p_revision > v_limite) then
    raise exception 'La fecha de vencimiento de la revisión técnica no es válida' using errcode = '22023';
  end if;
  update public.vehiculos set soat_vence = p_soat, revision_tecnica_vence = p_revision where id = p_id;
end $$;

-- tipo: soat | revision_tecnica | mantenimiento. dias: días hasta el vencimiento (negativo si
-- ya venció; null si el mantenimiento es solo por kilometraje).
create function public.alertas_vehiculos(p_dias integer)
returns table (
  tipo text, vehiculo_id uuid, placa text, cliente text, detalle text, vence date, dias integer,
  mantenimiento_id uuid
) language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_dias is null or p_dias not between 1 and 90 then
    raise exception 'El plazo de alertas debe estar entre 1 y 90 días' using errcode = '22023';
  end if;
  return query
  select a.tipo, a.vehiculo_id, a.placa, a.cliente, a.detalle, a.vence, (a.vence - v_hoy)::integer, a.mantenimiento_id
  from (
    select 'soat'::text tipo, v.id vehiculo_id, v.placa, c.nombre cliente,
      'SOAT'::text detalle, v.soat_vence vence, null::uuid mantenimiento_id
    from public.vehiculos v join public.clientes c on c.id = v.cliente_id
    where v.soat_vence <= v_hoy + p_dias
    union all
    select 'revision_tecnica', v.id, v.placa, c.nombre, 'Revisión técnica', v.revision_tecnica_vence, null
    from public.vehiculos v join public.clientes c on c.id = v.cliente_id
    where v.revision_tecnica_vence <= v_hoy + p_dias
    union all
    select 'mantenimiento', v.id, v.placa, c.nombre,
      m.descripcion || case when m.proximo_km is not null
        then ' · a los ' || to_char(m.proximo_km, 'FM999G999G999') || ' km (hoy ' ||
          to_char(v.kilometraje, 'FM999G999G999') || ' km)' else '' end,
      m.proxima_fecha, m.id
    from public.mantenimientos m
    join public.vehiculos v on v.id = m.vehiculo_id
    join public.clientes c on c.id = v.cliente_id
    where m.estado = 'programado'
      and (m.proxima_fecha <= v_hoy + p_dias or m.proximo_km <= v.kilometraje)
  ) a
  order by a.vence nulls first, a.placa, a.tipo
  limit 300;
end $$;

revoke all on function public.actualizar_vencimientos_vehiculo(uuid, date, date),
  public.alertas_vehiculos(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.actualizar_vencimientos_vehiculo(uuid, date, date),
  public.alertas_vehiculos(integer)
  to authenticated;

alter table public.mantenimientos
  alter column visita_id drop not null,
  add constraint mantenimientos_vehiculo_cliente_fkey
    foreign key (vehiculo_id, cliente_id) references public.vehiculos(id, cliente_id);

create function public.programar_mantenimiento_vehiculo(
  vehiculo uuid, visita uuid, detalle text, siguiente_km integer, siguiente_fecha date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  ficha public.vehiculos;
  origen public.visitas;
  registro uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;

  if visita is not null then
    select v.* into origen from public.visitas v
      where v.id = visita and v.vehiculo_id = vehiculo and v.estado = 'entregado' for update;
    if not found then raise exception 'Visita entregada no disponible'; end if;
  end if;

  select v.* into ficha from public.vehiculos v where v.id = vehiculo for update;
  if not found then raise exception 'Vehículo no disponible'; end if;

  if visita is null and exists (
    select 1 from public.visitas v where v.vehiculo_id = vehiculo and v.estado = 'entregado'
  ) then
    raise exception 'Selecciona una visita entregada';
  end if;

  if (siguiente_km is not null and siguiente_km <= ficha.kilometraje)
     or (siguiente_fecha is not null and (
       not isfinite(siguiente_fecha) or siguiente_fecha <= (now() at time zone 'America/Lima')::date
     )) then
    raise exception 'El próximo mantenimiento debe ser posterior';
  end if;

  insert into public.mantenimientos (
    visita_id, vehiculo_id, cliente_id, operador_id, descripcion, proximo_km, proxima_fecha
  ) values (
    origen.id, ficha.id, ficha.cliente_id, coalesce(origen.operador_id, auth.uid()),
    trim(detalle), siguiente_km, siguiente_fecha
  ) returning id into registro;
  return registro;
end $$;

create or replace function public.programar_mantenimiento(
  visita uuid, detalle text, siguiente_km integer, siguiente_fecha date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare vehiculo uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;
  select v.vehiculo_id into vehiculo from public.visitas v where v.id = visita;
  if not found then raise exception 'Visita entregada no disponible'; end if;
  return public.programar_mantenimiento_vehiculo(vehiculo, visita, detalle, siguiente_km, siguiente_fecha);
end $$;

revoke all on function public.programar_mantenimiento_vehiculo(uuid, uuid, text, integer, date)
  from public, anon, authenticated, service_role;
grant execute on function public.programar_mantenimiento_vehiculo(uuid, uuid, text, integer, date)
  to authenticated;

-- PT-17.2 · Aviso al cliente de su próximo mantenimiento.
--   · mantenimientos_por_avisar_erp: lista del día con los mantenimientos programados cuya fecha
--     llega dentro del plazo (o cuyo kilometraje ya se alcanzó), con el mismo criterio que
--     alertas_vehiculos (PT-27.5). Trae el propietario vigente, su WhatsApp y el último aviso.
--   · registrar_aviso_mantenimiento_erp: deja constancia del recordatorio enviado con la
--     plantilla «recordatorio_mantenimiento» (PT-26.1) en mensajes_cliente (PT-26.2).
--   · Admin y ventas avisan; caja no.

create function public.mantenimientos_por_avisar_erp(p_dias integer)
returns table (
  mantenimiento_id uuid, vehiculo_id uuid, placa text, cliente text, whatsapp text, detalle text,
  proxima_fecha date, proximo_km integer, kilometraje integer, dias integer, ultimo_aviso timestamptz
) language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_dias is null or p_dias not between 0 and 60 then
    raise exception 'El plazo debe estar entre 0 y 60 días' using errcode = '22023';
  end if;
  return query
  select m.id, v.id, v.placa, c.nombre, c.whatsapp, m.descripcion, m.proxima_fecha, m.proximo_km,
    v.kilometraje, (m.proxima_fecha - v_hoy)::integer,
    (select max(x.registrado) from public.mensajes_cliente x where x.mantenimiento_id = m.id)
  from public.mantenimientos m
  join public.vehiculos v on v.id = m.vehiculo_id
  join public.clientes c on c.id = v.cliente_id
  where m.estado = 'programado'
    and (m.proxima_fecha <= v_hoy + p_dias or m.proximo_km <= v.kilometraje)
  order by m.proxima_fecha nulls first, v.placa
  limit 300;
end $$;
revoke all on function public.mantenimientos_por_avisar_erp(integer) from public, anon, authenticated, service_role;
grant execute on function public.mantenimientos_por_avisar_erp(integer) to authenticated;

create function public.registrar_aviso_mantenimiento_erp(p_mantenimiento uuid, p_canal text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.mantenimientos;
  v_cliente uuid;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_canal is null or p_canal not in ('whatsapp', 'correo') then
    raise exception 'Canal inválido' using errcode = '22023';
  end if;
  select * into m from public.mantenimientos where id = p_mantenimiento;
  if not found then
    raise exception 'Mantenimiento no encontrado' using errcode = '22023';
  end if;
  if m.estado <> 'programado' then
    raise exception 'Solo se avisa un mantenimiento programado' using errcode = '22023';
  end if;
  select cliente_id into v_cliente from public.vehiculos where id = m.vehiculo_id;
  insert into public.mensajes_cliente (cliente_id, mantenimiento_id, plantilla, canal, registrado_por)
  values (v_cliente, m.id, 'recordatorio_mantenimiento', p_canal, auth.uid());
end $$;
revoke all on function public.registrar_aviso_mantenimiento_erp(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.registrar_aviso_mantenimiento_erp(uuid, text) to authenticated;

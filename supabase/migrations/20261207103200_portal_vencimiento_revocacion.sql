-- PT-25.3 · Vencimiento y revocación del enlace del portal.
--   · El enlace deja de funcionar 30 días después de la entrega del vehículo (o a los 90 días de
--     emitido, lo que ocurra primero). La regla se evalúa en cada lectura: no hay tarea programada.
--   · El personal (admin y ventas) lo revoca desde la visita y deja de funcionar al instante;
--     también puede regenerarlo, lo que anula el anterior (PT-25.1).
--   · enlace_portal_erp informa al panel si hay un enlace activo y hasta cuándo, sin la huella.

create function privado.vence_enlace_portal(p_enlace privado.enlaces_portal, p_salida timestamptz)
returns timestamptz language sql immutable set search_path = '' as $$
  select least(p_enlace.vence, p_salida + interval '30 days')
$$;
revoke all on function privado.vence_enlace_portal(privado.enlaces_portal, timestamptz)
  from public, anon, authenticated, service_role;

create or replace function public.ver_orden_publica(p_huella text, p_ip inet) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not privado.permitir_intento_enlace(p_ip) then return null; end if;
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then return null; end if;
  return (
    select jsonb_build_object(
      'codigo', o.codigo,
      'placa', ve.placa,
      'vehiculo', btrim(ve.marca || ' ' || ve.modelo),
      'estado', o.estado,
      'estado_desde', o.estado_desde,
      'ingreso', vi.ingreso,
      'salida', vi.salida,
      'fecha_prometida', o.fecha_prometida,
      'tareas_total', (select count(*)::int from public.ot_tareas t where t.orden_id = o.id and t.estado <> 'anulada'),
      'tareas_terminadas', (select count(*)::int from public.ot_tareas t where t.orden_id = o.id and t.estado = 'terminada'),
      'linea', coalesce((
        select jsonb_agg(jsonb_build_object('fecha', ev.registrado, 'tipo', ev.tipo, 'estado', ev.estado_nuevo,
            'acta', case when ev.tipo = 'acta' then
              case when ev.detalle like 'Acta de ingreso%' then 'ingreso' else 'salida' end end)
          order by ev.registrado, ev.id)
        from public.ot_eventos ev
        where ev.orden_id = o.id and ev.tipo in ('apertura', 'estado', 'acta')
          and (ev.tipo <> 'estado' or ev.estado_nuevo is not null)
          and not (ev.historico and ev.tipo = 'estado')), '[]'::jsonb))
    from privado.enlaces_portal e
    join public.ordenes_trabajo o on o.id = e.orden_id
    join public.visitas vi on vi.id = o.visita_id
    join public.vehiculos ve on ve.id = o.vehiculo_id
    where e.huella = p_huella and e.revocado is null
      and privado.vence_enlace_portal(e, vi.salida) > clock_timestamp()
      and o.estado <> 'cancelado'
  );
end $$;
revoke all on function public.ver_orden_publica(text, inet) from public, anon, authenticated, service_role;
grant execute on function public.ver_orden_publica(text, inet) to service_role;

create function public.revocar_enlace_portal_erp(p_orden uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform 1 from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  update privado.enlaces_portal set revocado = clock_timestamp(), revocado_por = auth.uid()
  where orden_id = p_orden and revocado is null;
  if found then
    perform privado.registrar_evento_ot(p_orden, 'nota', 'Enlace del portal del cliente revocado');
  end if;
end $$;
revoke all on function public.revocar_enlace_portal_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.revocar_enlace_portal_erp(uuid) to authenticated;

create function public.enlace_portal_erp(p_orden uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object('emitido', e.emitido, 'vence', privado.vence_enlace_portal(e, vi.salida),
      'vigente', privado.vence_enlace_portal(e, vi.salida) > clock_timestamp())
    from privado.enlaces_portal e
    join public.ordenes_trabajo o on o.id = e.orden_id
    join public.visitas vi on vi.id = o.visita_id
    where e.orden_id = p_orden and e.revocado is null
  );
end $$;
revoke all on function public.enlace_portal_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.enlace_portal_erp(uuid) to authenticated;

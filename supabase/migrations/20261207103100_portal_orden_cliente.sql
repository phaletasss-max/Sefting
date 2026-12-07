-- PT-25.1 · Portal del cliente: estado de la orden por enlace opaco.
--   · Mismo modelo de seguridad que PT-24.2: el token (32 bytes aleatorios) solo existe en el
--     servidor y en el enlace; la base guarda su huella SHA-256. Un enlace activo por orden:
--     emitir otro revoca el anterior.
--   · ver_orden_publica solo la invoca el servidor de la landing con service_role y comparte el
--     límite de 20 intentos por minuto e IP de privado.permitir_intento_enlace.
--   · Devuelve solo esa orden: placa, vehículo, código, estado, fecha prometida, avance de tareas
--     y una línea de tiempo de estados y actas. Sin IDs internos, importes, notas internas,
--     detalle de los cambios ni nombres del personal.

create table privado.enlaces_portal (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  huella text not null unique check (huella ~ '^[0-9a-f]{64}$'),
  emitido_por uuid not null references public.perfiles(id),
  emitido timestamptz not null default clock_timestamp(),
  vence timestamptz not null,
  revocado timestamptz,
  revocado_por uuid references public.perfiles(id),
  check (vence > emitido),
  check (revocado is not null or revocado_por is null)
);
create unique index enlace_portal_activo on privado.enlaces_portal (orden_id) where revocado is null;
alter table privado.enlaces_portal enable row level security;
revoke all on privado.enlaces_portal from public, anon, authenticated, service_role;

create function public.emitir_enlace_portal_erp(p_orden uuid, p_huella text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  o public.ordenes_trabajo;
  v_vence timestamptz := clock_timestamp() + interval '90 days';
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_huella is null or p_huella !~ '^[0-9a-f]{64}$' then
    raise exception 'Enlace inválido' using errcode = '22023';
  end if;
  select * into o from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if o.estado = 'cancelado' then
    raise exception 'La orden % está cancelada: no se comparte', o.codigo using errcode = '22023';
  end if;
  update privado.enlaces_portal set revocado = clock_timestamp(), revocado_por = auth.uid()
  where orden_id = o.id and revocado is null;
  insert into privado.enlaces_portal (orden_id, huella, emitido_por, vence)
  values (o.id, p_huella, auth.uid(), v_vence);
  perform privado.registrar_evento_ot(o.id, 'nota', 'Enlace del portal del cliente emitido');
  return v_vence;
end $$;
revoke all on function public.emitir_enlace_portal_erp(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.emitir_enlace_portal_erp(uuid, text) to authenticated;

create function public.ver_orden_publica(p_huella text, p_ip inet) returns jsonb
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
    where e.huella = p_huella and e.revocado is null and e.vence > clock_timestamp()
      and o.estado <> 'cancelado'
  );
end $$;
revoke all on function public.ver_orden_publica(text, inet) from public, anon, authenticated, service_role;
grant execute on function public.ver_orden_publica(text, inet) to service_role;

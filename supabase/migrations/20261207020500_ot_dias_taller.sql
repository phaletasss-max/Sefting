-- PT-21.5 · Días en taller y vehículos sin recoger.
--   · Días en taller: días calendario de Lima desde el ingreso hasta hoy (o hasta la salida).
--   · Sin recoger: orden Terminada (o Cancelada) cuyo vehículo sigue en el taller; los días se
--     cuentan desde que terminó. Pasados los días de gracia aparece en la alerta del tablero.
--   · parametros_taller guarda los días de gracia (lo cambia administración). El cobro de cochera
--     por día queda pendiente de decisión del negocio: no se cobra nada automáticamente.

create table public.parametros_taller (
  id uuid primary key default gen_random_uuid(),
  unico boolean not null default true unique check (unico),
  dias_gracia_recojo integer not null default 3 check (dias_gracia_recojo between 0 and 60),
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);
insert into public.parametros_taller (dias_gracia_recojo) values (3);
alter table public.parametros_taller enable row level security;
revoke all on public.parametros_taller from public, anon, authenticated, service_role;
grant select on public.parametros_taller to authenticated;
create policy parametros_taller_lectura on public.parametros_taller for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_parametros_taller after insert or update or delete on public.parametros_taller
  for each row execute function privado.registrar_auditoria();

create function public.actualizar_parametros_taller(p_dias_gracia integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración cambia los parámetros del taller' using errcode = '42501';
  end if;
  if p_dias_gracia is null or p_dias_gracia not between 0 and 60 then
    raise exception 'Los días de gracia van de 0 a 60' using errcode = '22023';
  end if;
  update public.parametros_taller set dias_gracia_recojo = p_dias_gracia, actualizado = now(),
    actualizado_por = auth.uid()
  where unico;
end $$;
revoke all on function public.actualizar_parametros_taller(integer) from public, anon, service_role;
grant execute on function public.actualizar_parametros_taller(integer) to authenticated;

-- Días calendario de Lima entre dos instantes.
create function privado.dias_lima(p_desde timestamptz, p_hasta timestamptz) returns integer
language sql stable set search_path = '' as $$
  select ((p_hasta at time zone 'America/Lima')::date - (p_desde at time zone 'America/Lima')::date)
$$;
revoke all on function privado.dias_lima(timestamptz, timestamptz) from public, anon, authenticated, service_role;

-- Vehículos terminados o cancelados que siguen en el taller, con sus días desde que terminaron.
create function privado.sin_recoger() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(f order by f.dias_sin_recoger desc, f.codigo), '[]'::jsonb) from (
    select v.id as visita_id, o.codigo, ve.placa, o.estado, c.nombre as cliente, c.telefono,
      coalesce(case when o.estado = 'terminado' then o.finalizada else o.cancelada end, o.estado_desde) as desde,
      privado.dias_lima(coalesce(case when o.estado = 'terminado' then o.finalizada else o.cancelada end,
        o.estado_desde), now()) as dias_sin_recoger,
      privado.dias_lima(coalesce(case when o.estado = 'terminado' then o.finalizada else o.cancelada end,
        o.estado_desde), now()) > p.dias_gracia_recojo as fuera_de_gracia
    from public.ordenes_trabajo o
    join public.visitas v on v.id = o.visita_id
    join public.vehiculos ve on ve.id = v.vehiculo_id
    join public.clientes c on c.id = v.cliente_id
    cross join public.parametros_taller p
    where v.salida is null and o.estado in ('terminado', 'cancelado') and p.unico
  ) f
$$;
revoke all on function privado.sin_recoger() from public, anon, authenticated, service_role;

create function public.vehiculos_sin_recoger_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return privado.sin_recoger();
end $$;
revoke all on function public.vehiculos_sin_recoger_erp() from public, anon, service_role;
grant execute on function public.vehiculos_sin_recoger_erp() to authenticated;

-- ---------------------------------------------------------------- Tablero con días
create or replace function public.tablero_taller_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total_abiertas', (select count(*) from public.visitas where salida is null),
    'total_entregadas', (select count(*) from public.visitas where salida is not null),
    'dias_gracia', (select dias_gracia_recojo from public.parametros_taller where unico),
    'sin_recoger', privado.sin_recoger(),
    'bahias', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'nombre', b.nombre, 'exclusiva', b.exclusiva,
          'ocupada_por', (select jsonb_agg(jsonb_build_object('visita_id', o.visita_id, 'codigo', o.codigo,
                'placa', o.placa) order by o.numero)
              from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
              where o.bahia_id = b.id and v.salida is null))
        order by b.orden, b.nombre)
      from public.bahias b where b.activo
    ), '[]'::jsonb),
    'abiertas', coalesce((
      select jsonb_agg(f order by f.ingreso, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde, o.bahia_id, b.nombre as bahia, o.fecha_prometida,
          (o.fecha_prometida < now() and o.estado not in ('terminado', 'entregado', 'cancelado')) as vencida,
          privado.dias_lima(v.ingreso, now()) as dias_taller,
          case when o.estado in ('terminado', 'cancelado') then privado.dias_lima(
            coalesce(case when o.estado = 'terminado' then o.finalizada else o.cancelada end, o.estado_desde), now())
          end as dias_sin_recoger,
          coalesce((select jsonb_agg(p.nombre order by m.responsable desc, p.nombre)
            from public.ot_mecanicos m join public.perfiles p on p.id = m.mecanico_id
            where m.orden_id = o.id and m.retirado is null), '[]'::jsonb) as mecanicos
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        left join public.bahias b on b.id = o.bahia_id
        where v.salida is null
        order by v.ingreso, v.id limit 120
      ) f
    ), '[]'::jsonb),
    'entregadas', coalesce((
      select jsonb_agg(f order by f.salida desc, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde, null::uuid as bahia_id, null::text as bahia,
          o.fecha_prometida, false as vencida, privado.dias_lima(v.ingreso, v.salida) as dias_taller,
          null::integer as dias_sin_recoger, '[]'::jsonb as mecanicos
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        where v.salida is not null
        order by v.salida desc, v.id limit 20
      ) f
    ), '[]'::jsonb)
  );
end $$;

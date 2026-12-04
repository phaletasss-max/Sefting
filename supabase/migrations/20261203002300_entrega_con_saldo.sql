-- Un vehículo con trabajo cobrable solo se entrega si su venta está pagada,
-- o si el administrador autoriza la entrega con saldo pendiente (con motivo).
-- La regla vive en un trigger del acta de salida, así cubre cualquier camino de entrega.

create table public.autorizaciones_entrega (
  id uuid primary key default gen_random_uuid(),
  visita_id uuid not null unique references public.visitas(id),
  saldo numeric(12,2) not null check (saldo >= 0),
  motivo text not null check (length(btrim(motivo)) between 5 and 240),
  autorizada timestamptz not null default now(),
  autorizada_por uuid not null references public.perfiles(id)
);
alter table public.autorizaciones_entrega enable row level security;
revoke all on public.autorizaciones_entrega from public, anon, authenticated, service_role;
grant select on public.autorizaciones_entrega to authenticated;
create policy leer_autorizaciones_entrega on public.autorizaciones_entrega for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_autorizaciones_entrega after insert or update or delete on public.autorizaciones_entrega
  for each row execute function privado.registrar_auditoria();

-- Qué falta para entregar: venta registrada y saldo cero, salvo autorización.
create function privado.estado_entrega(p_visita uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones;
  v_venta uuid;
  v_total numeric := 0;
  v_cobrado numeric := 0;
  v_autorizacion jsonb;
  v_requiere boolean;
begin
  select * into v_cotizacion from public.cotizaciones where visita_id = p_visita;
  -- Sin cotización, cotización rechazada o trabajo sin costo: no hay nada que cobrar.
  v_requiere := found and v_cotizacion.rechazada is null and v_cotizacion.subtotal > 0;
  select v.id, v.total, coalesce((select sum(c.importe) from public.ventas_taller_cobros c where c.venta_id = v.id), 0)
    into v_venta, v_total, v_cobrado
  from public.ventas_taller v
  where v.visita_id = p_visita and v.anulada is null;
  select jsonb_build_object('motivo', a.motivo, 'saldo', a.saldo, 'autorizada', a.autorizada,
      'autorizada_por', coalesce(p.nombre, ''))
    into v_autorizacion
  from public.autorizaciones_entrega a left join public.perfiles p on p.id = a.autorizada_por
  where a.visita_id = p_visita;
  return jsonb_build_object(
    'requiere_cobro', v_requiere,
    'venta_id', v_venta,
    'total', coalesce(v_total, 0),
    'cobrado', coalesce(v_cobrado, 0),
    'saldo', greatest(coalesce(v_total, 0) - coalesce(v_cobrado, 0), 0),
    'autorizacion', v_autorizacion,
    'habilitada', not v_requiere or v_autorizacion is not null
      or (v_venta is not null and coalesce(v_total, 0) - coalesce(v_cobrado, 0) <= 0)
  );
end $$;
revoke all on function privado.estado_entrega(uuid) from public, anon, authenticated, service_role;

create function privado.verificar_entrega() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_estado jsonb;
begin
  if new.tipo <> 'salida' then
    return new;
  end if;
  v_estado := privado.estado_entrega(new.visita_id);
  if (v_estado->>'habilitada')::boolean then
    return new;
  end if;
  if v_estado->>'venta_id' is null then
    raise exception 'Registra la venta del servicio antes de entregar el vehículo, o pide la autorización del administrador'
      using errcode = '22023';
  end if;
  raise exception 'Falta cobrar S/ % de la venta. Registra el cobro o pide la autorización del administrador',
    to_char((v_estado->>'saldo')::numeric, 'FM999999990.00')
    using errcode = '22023';
end $$;
revoke all on function privado.verificar_entrega() from public, anon, authenticated, service_role;
create trigger actas_verificar_entrega before insert on public.actas
  for each row execute function privado.verificar_entrega();

create function public.estado_entrega_erp(p_visita uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return privado.estado_entrega(p_visita);
end $$;

create function public.autorizar_entrega(p_visita uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_estado public.visitas.estado%type;
  v_entrega jsonb;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo el administrador autoriza entregas con saldo pendiente' using errcode = '42501';
  end if;
  if length(v_motivo) not between 5 and 240 then
    raise exception 'Escribe el motivo de la autorización (5 a 240 caracteres)' using errcode = '22023';
  end if;
  select estado into v_estado from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  if v_estado <> 'listo' then
    raise exception 'Solo se autoriza la entrega de un vehículo listo' using errcode = '22023';
  end if;
  v_entrega := privado.estado_entrega(p_visita);
  if (v_entrega->>'habilitada')::boolean then
    raise exception 'La entrega no necesita autorización' using errcode = '22023';
  end if;
  insert into public.autorizaciones_entrega (visita_id, saldo, motivo, autorizada_por)
  values (p_visita,
    case when v_entrega->>'venta_id' is null then 0 else (v_entrega->>'saldo')::numeric end,
    v_motivo, auth.uid());
end $$;

revoke all on function public.estado_entrega_erp(uuid) from public, anon, service_role;
revoke all on function public.autorizar_entrega(uuid, text) from public, anon, service_role;
grant execute on function public.estado_entrega_erp(uuid) to authenticated;
grant execute on function public.autorizar_entrega(uuid, text) to authenticated;

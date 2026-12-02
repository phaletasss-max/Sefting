create table public.mantenimientos (
  id uuid primary key default gen_random_uuid(),
  legacy_id text unique,
  visita_id uuid not null,
  vehiculo_id uuid not null,
  cliente_id uuid not null,
  operador_id uuid not null references public.perfiles(id),
  descripcion text not null check (length(trim(descripcion)) between 2 and 1000),
  registrado timestamptz not null default now(),
  proximo_km integer check (proximo_km between 0 and 5000000),
  proxima_fecha date,
  estado text not null default 'programado' check (estado in ('programado','atendido','anulado')),
  check (proximo_km is not null or proxima_fecha is not null),
  foreign key (visita_id,vehiculo_id,cliente_id) references public.visitas(id,vehiculo_id,cliente_id)
);
create index mantenimientos_vehiculo_idx on public.mantenimientos(vehiculo_id,registrado desc);
alter table public.mantenimientos enable row level security;
revoke all on public.mantenimientos from public,anon,authenticated,service_role;
grant select on public.mantenimientos to authenticated;
create policy mantenimientos_lectura on public.mantenimientos for select to authenticated
using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create trigger auditoria_mantenimientos after insert or update on public.mantenimientos
for each row execute function privado.registrar_auditoria();

create function public.programar_mantenimiento(
  visita uuid, detalle text, siguiente_km integer, siguiente_fecha date
) returns uuid language plpgsql security definer set search_path='' as $$
declare contexto public.visitas;
  km_actual integer;
  fecha_lima date := (now() at time zone 'America/Lima')::date;
  registro uuid;
begin
  if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
  select v.* into strict contexto from public.visitas v where v.id=visita and v.estado='entregado' for update;
  select v.kilometraje into strict km_actual from public.vehiculos v where v.id=contexto.vehiculo_id;
  if (siguiente_km is not null and siguiente_km <= km_actual)
     or (siguiente_fecha is not null and siguiente_fecha <= fecha_lima)
  then raise exception 'El próximo mantenimiento debe ser posterior'; end if;
  insert into public.mantenimientos(visita_id,vehiculo_id,cliente_id,operador_id,descripcion,proximo_km,proxima_fecha)
  values(contexto.id,contexto.vehiculo_id,contexto.cliente_id,contexto.operador_id,trim(detalle),siguiente_km,siguiente_fecha)
  returning id into registro;
  return registro;
end $$;

create function public.resolver_mantenimiento(registro uuid, nuevo_estado text)
returns void language plpgsql security definer set search_path='' as $$
begin
  if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
  if nuevo_estado is null or nuevo_estado not in ('atendido','anulado') then raise exception 'Estado inválido'; end if;
  update public.mantenimientos set estado=nuevo_estado where id=registro and estado='programado';
  if not found then raise exception 'Mantenimiento no disponible'; end if;
end $$;

revoke all on function public.programar_mantenimiento(uuid,text,integer,date),public.resolver_mantenimiento(uuid,text) from public,anon;
grant execute on function public.programar_mantenimiento(uuid,text,integer,date),public.resolver_mantenimiento(uuid,text) to authenticated;

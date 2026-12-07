-- PT-26.2 · Registro de mensajes enviados al cliente.
--   · El panel arma el mensaje con la plantilla (PT-26.1) y abre WhatsApp con un enlace wa.me;
--     la base solo registra qué plantilla se envió, por qué canal, a qué cliente y quién lo hizo.
--   · No se guarda el texto: puede llevar el enlace del portal, que es una credencial.
--   · El envío desde una orden queda además en su línea de tiempo (PT-21.4).
--   · mensajes_cliente no se edita ni se borra (solo insert por función).

create table public.mensajes_cliente (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references public.clientes(id),
  orden_id uuid references public.ordenes_trabajo(id),
  mantenimiento_id uuid references public.mantenimientos(id),
  plantilla text not null references public.plantillas_mensaje(clave),
  canal text not null check (canal in ('whatsapp', 'correo')),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id)
);
create index mensajes_cliente_orden on public.mensajes_cliente (orden_id, registrado) where orden_id is not null;
create index mensajes_cliente_mantenimiento on public.mensajes_cliente (mantenimiento_id, registrado)
  where mantenimiento_id is not null;

alter table public.mensajes_cliente enable row level security;
revoke all on public.mensajes_cliente from public, anon, authenticated, service_role;
grant select on public.mensajes_cliente to authenticated;
create policy mensajes_cliente_lectura on public.mensajes_cliente for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_mensajes_cliente after insert or update or delete on public.mensajes_cliente
  for each row execute function privado.registrar_auditoria();

create function public.registrar_mensaje_orden_erp(p_orden uuid, p_plantilla text, p_canal text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  o public.ordenes_trabajo;
  v_nombre text;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_canal is null or p_canal not in ('whatsapp', 'correo') then
    raise exception 'Canal inválido' using errcode = '22023';
  end if;
  select nombre into v_nombre from public.plantillas_mensaje where clave = p_plantilla;
  if not found then
    raise exception 'Plantilla no encontrada' using errcode = '22023';
  end if;
  select * into o from public.ordenes_trabajo where id = p_orden;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  insert into public.mensajes_cliente (cliente_id, orden_id, plantilla, canal, registrado_por)
  values (o.cliente_id, o.id, p_plantilla, p_canal, auth.uid());
  perform privado.registrar_evento_ot(o.id, 'nota', 'Mensaje «' || v_nombre || '» enviado por ' ||
    case p_canal when 'whatsapp' then 'WhatsApp' else 'correo' end);
end $$;
revoke all on function public.registrar_mensaje_orden_erp(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.registrar_mensaje_orden_erp(uuid, text, text) to authenticated;

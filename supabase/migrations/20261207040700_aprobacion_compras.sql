-- PT-08.1 · Orden de compra con aprobación sobre un tope configurable.
--   · Estados de aprobación: borrador → por_aprobar → aprobada; la recepción (recibida_en) y la
--     anulación siguen en sus columnas. Una orden solo se recibe aprobada.
--   · Enviar a aprobación aprueba sola la orden que no supera el tope vigente; la que lo supera
--     queda «por aprobar» hasta que un administrador la aprueba. Sin tope configurado, toda orden
--     pasa por aprobación.
--   · El tope se guarda en tope_aprobacion_compras con su historial (nada se borra).
--   · Una orden por aprobar o aprobada no cambia de líneas ni de total: se devuelve a borrador
--     con motivo para corregirla.
-- No se reemplaza crear, editar, recibir ni anular compra: las reglas viven en disparadores. Las
-- compras siguen siendo solo de administración hasta que PT-12/PT-31 habiliten otros roles.

alter table public.compras_erp
  add column aprobacion text not null default 'borrador'
    check (aprobacion in ('borrador', 'por_aprobar', 'aprobada')),
  add column enviada timestamptz,
  add column enviada_por uuid references public.perfiles(id),
  add column aprobada timestamptz,
  add column aprobada_por uuid references public.perfiles(id),
  add column aprobacion_automatica boolean,
  add column tope_aplicado numeric(12,2),
  add column motivo_devolucion text check (length(motivo_devolucion) <= 240);

-- Las órdenes ya recibidas quedan aprobadas (históricas, sin aprobador); las pendientes pasan por
-- aprobación desde el borrador.
update public.compras_erp set aprobacion = 'aprobada' where recibida_en is not null;

create table public.tope_aprobacion_compras (
  id uuid primary key default gen_random_uuid(),
  tope numeric(12,2) not null check (tope >= 0),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  registrado_por uuid not null references public.perfiles(id),
  registrado timestamptz not null default now()
);
alter table public.tope_aprobacion_compras enable row level security;
revoke all on public.tope_aprobacion_compras from public, anon, authenticated, service_role;
grant select on public.tope_aprobacion_compras to authenticated;
create policy lectura_admin on public.tope_aprobacion_compras for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create trigger auditoria_tope_aprobacion_compras after insert or update or delete on public.tope_aprobacion_compras
  for each row execute function privado.registrar_auditoria();

create function privado.tope_aprobacion_compra() returns numeric
language sql stable security definer set search_path = '' as $$
  select t.tope from public.tope_aprobacion_compras t order by t.registrado desc, t.id desc limit 1;
$$;

-- Reglas de la orden según su estado de aprobación.
create function privado.controlar_aprobacion_compra() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.recibida_en is not null and old.recibida_en is null and new.aprobacion <> 'aprobada' then
    raise exception 'La orden debe estar aprobada antes de recibirla' using errcode = '22023';
  end if;
  if new.total is distinct from old.total and old.aprobacion <> 'borrador' then
    raise exception 'La orden está por aprobar o aprobada: devuélvela a borrador para corregirla' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger controlar_aprobacion_compra before update on public.compras_erp
  for each row execute function privado.controlar_aprobacion_compra();

create function privado.controlar_lineas_compra() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.compras_erp c
    where c.id = coalesce(new.compra_id, old.compra_id) and c.aprobacion <> 'borrador') then
    raise exception 'La orden está por aprobar o aprobada: devuélvela a borrador para corregirla' using errcode = '22023';
  end if;
  return coalesce(new, old);
end $$;
create trigger controlar_lineas_compra before insert or update or delete on public.lineas_compra_erp
  for each row execute function privado.controlar_lineas_compra();

revoke all on function privado.tope_aprobacion_compra(), privado.controlar_aprobacion_compra(),
  privado.controlar_lineas_compra() from public, anon, authenticated, service_role;

create function public.guardar_tope_aprobacion_compra(p_tope numeric, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_tope is null or p_tope < 0 or p_tope > 9999999999.99 or scale(p_tope) > 2 then
    raise exception 'El tope debe ser un monto en soles con hasta dos decimales' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del cambio (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  if privado.tope_aprobacion_compra() is not distinct from p_tope then
    return (select id from public.tope_aprobacion_compras order by registrado desc, id desc limit 1);
  end if;
  insert into public.tope_aprobacion_compras (tope, motivo, registrado_por)
  values (p_tope, v_motivo, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.enviar_compra_aprobacion(p_compra uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_tope numeric := privado.tope_aprobacion_compra();
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.anulada is not null or v_compra.recibida_en is not null then
    raise exception 'La orden ya está anulada o recibida' using errcode = '22023';
  end if;
  if v_compra.aprobacion <> 'borrador' then
    return v_compra.aprobacion;
  end if;
  if v_compra.total <= 0 then
    raise exception 'La orden debe tener un importe positivo' using errcode = '22023';
  end if;
  if v_tope is not null and v_compra.total <= v_tope then
    update public.compras_erp set aprobacion = 'aprobada', enviada = now(), enviada_por = auth.uid(),
      aprobada = now(), aprobada_por = auth.uid(), aprobacion_automatica = true, tope_aplicado = v_tope,
      motivo_devolucion = null
    where id = p_compra;
    return 'aprobada';
  end if;
  update public.compras_erp set aprobacion = 'por_aprobar', enviada = now(), enviada_por = auth.uid(),
    aprobada = null, aprobada_por = null, aprobacion_automatica = null, tope_aplicado = v_tope,
    motivo_devolucion = null
  where id = p_compra;
  return 'por_aprobar';
end $$;

create function public.aprobar_compra_erp(p_compra uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_compra public.compras_erp;
begin
  if v_rol is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_rol <> 'admin' then
    if v_compra.tope_aplicado is null or v_compra.total > v_compra.tope_aplicado then
      raise exception 'Solo un administrador aprueba órdenes sobre el tope de aprobación' using errcode = '42501';
    end if;
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_compra.aprobacion = 'aprobada' then return; end if;
  if v_compra.aprobacion <> 'por_aprobar' or v_compra.anulada is not null then
    raise exception 'Solo se aprueba una orden enviada a aprobación' using errcode = '22023';
  end if;
  update public.compras_erp set aprobacion = 'aprobada', aprobada = now(), aprobada_por = auth.uid(),
    aprobacion_automatica = false
  where id = p_compra;
end $$;

create function public.devolver_compra_borrador(p_compra uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_compra public.compras_erp;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null or v_compra.anulada is not null then
    raise exception 'La orden ya está recibida o anulada' using errcode = '22023';
  end if;
  if v_compra.aprobacion = 'borrador' then return; end if;
  update public.compras_erp set aprobacion = 'borrador', aprobada = null, aprobada_por = null,
    aprobacion_automatica = null, motivo_devolucion = v_motivo
  where id = p_compra;
end $$;

revoke all on function public.guardar_tope_aprobacion_compra(numeric, text), public.enviar_compra_aprobacion(uuid),
  public.aprobar_compra_erp(uuid), public.devolver_compra_borrador(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_tope_aprobacion_compra(numeric, text), public.enviar_compra_aprobacion(uuid),
  public.aprobar_compra_erp(uuid), public.devolver_compra_borrador(uuid, text)
  to authenticated;

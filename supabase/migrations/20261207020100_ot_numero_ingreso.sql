-- PT-21.1 · La orden de trabajo nace con el ingreso y tiene número correlativo OT-000001.
--   · Cada visita nueva crea su orden de trabajo en el mismo momento (trigger), con su número
--     tomado de un contador bajo bloqueo: sin saltos ni duplicados y nunca desde el navegador.
--   · Las visitas existentes reciben su orden y su número en orden de fecha de ingreso.
--   · La orden guarda el motivo de ingreso y los problemas que reporta el cliente
--     (ingresar_visita_ot). El mecánico se asigna después: operador_id pasa a ser opcional.
--   · avanzar_visita sigue insertando la orden al asignar al mecánico: un trigger convierte ese
--     insert en la actualización de la orden que ya existe, sin reescribir avanzar_visita.

create table privado.correlativo_ot (
  id boolean primary key default true check (id),
  ultimo integer not null check (ultimo >= 0)
);
revoke all on privado.correlativo_ot from public, anon, authenticated, service_role;

alter table public.ordenes_trabajo
  alter column operador_id drop not null,
  alter column descripcion set default '',
  add column numero integer,
  add column motivo_ingreso text,
  add column problemas_reportados text,
  add constraint ordenes_trabajo_motivo check (
    (motivo_ingreso is null or length(motivo_ingreso) between 3 and 500)
    and (problemas_reportados is null or length(problemas_reportados) between 1 and 2000)
  );

-- Visitas anteriores sin orden: la orden se crea con la fecha de ingreso y sin mecánico.
insert into public.ordenes_trabajo (visita_id, vehiculo_id, cliente_id, operador_id, descripcion, placa, creada)
select v.id, v.vehiculo_id, v.cliente_id, null, '', ve.placa, v.ingreso
from public.visitas v
join public.vehiculos ve on ve.id = v.vehiculo_id
where not exists (select 1 from public.ordenes_trabajo o where o.visita_id = v.id);

-- Numeración de todas las órdenes por fecha de ingreso de su visita.
with numerada as (
  select o.id, row_number() over (order by v.ingreso, v.id) as n
  from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
)
update public.ordenes_trabajo o set numero = numerada.n from numerada where numerada.id = o.id;

insert into privado.correlativo_ot (id, ultimo)
values (true, coalesce((select max(numero) from public.ordenes_trabajo), 0));

alter table public.ordenes_trabajo
  alter column numero set not null,
  add constraint ordenes_trabajo_numero_positivo check (numero > 0),
  add constraint ordenes_trabajo_numero_unico unique (numero),
  add column codigo text generated always as (
    'OT-' || case when numero < 1000000 then lpad(numero::text, 6, '0') else numero::text end
  ) stored;

-- ---------------------------------------------------------------- Número y una orden por visita
create function privado.ot_antes_de_insertar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_existente uuid;
begin
  select id into v_existente from public.ordenes_trabajo where visita_id = new.visita_id for update;
  if found then
    -- La orden nació con el ingreso: la asignación del mecánico la completa.
    update public.ordenes_trabajo set
      operador_id = coalesce(new.operador_id, operador_id),
      descripcion = case when btrim(coalesce(new.descripcion, '')) <> '' then new.descripcion else descripcion end,
      placa = coalesce(new.placa, placa),
      garantia_dias = coalesce(new.garantia_dias, garantia_dias),
      garantia_hasta = coalesce(new.garantia_hasta, garantia_hasta),
      finalizada = coalesce(new.finalizada, finalizada),
      legacy_id = coalesce(legacy_id, new.legacy_id)
    where id = v_existente;
    return null;
  end if;
  update privado.correlativo_ot set ultimo = ultimo + 1 where id returning ultimo into new.numero;
  return new;
end $$;
revoke all on function privado.ot_antes_de_insertar() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_numero before insert on public.ordenes_trabajo
  for each row execute function privado.ot_antes_de_insertar();

-- El número y la visita de una orden no cambian nunca.
create function privado.ot_numero_fijo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.numero is distinct from old.numero or new.visita_id is distinct from old.visita_id then
    raise exception 'El número de la orden de trabajo no se puede cambiar' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.ot_numero_fijo() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_numero_fijo before update on public.ordenes_trabajo
  for each row execute function privado.ot_numero_fijo();

-- Cada visita nueva crea su orden de trabajo.
create function privado.ot_desde_visita() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ordenes_trabajo (visita_id, vehiculo_id, cliente_id, operador_id, descripcion, placa, creada)
  select new.id, new.vehiculo_id, new.cliente_id, null, '', v.placa, new.ingreso
  from public.vehiculos v where v.id = new.vehiculo_id;
  return null;
end $$;
revoke all on function privado.ot_desde_visita() from public, anon, authenticated, service_role;
create trigger visitas_crear_orden after insert on public.visitas
  for each row execute function privado.ot_desde_visita();

-- ---------------------------------------------------------------- Motivo de ingreso
create function privado.texto_ingreso_ot(p_motivo text, p_problemas text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_problemas text := nullif(btrim(coalesce(p_problemas, '')), '');
begin
  if length(v_motivo) not between 3 and 500 then
    raise exception 'Escribe el motivo de ingreso (3 a 500 caracteres)' using errcode = '22023';
  end if;
  if length(v_problemas) > 2000 then
    raise exception 'Los problemas que reporta el cliente admiten hasta 2000 caracteres' using errcode = '22023';
  end if;
  return jsonb_build_object('motivo', v_motivo, 'problemas', v_problemas);
end $$;
revoke all on function privado.texto_ingreso_ot(text, text) from public, anon, authenticated, service_role;

-- Ingreso con orden de trabajo: el acta de ingreso de siempre más el motivo y los problemas.
create function public.ingresar_visita_ot(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_texto jsonb;
  v_visita uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_texto := privado.texto_ingreso_ot(p->>'motivo_ingreso', p->>'problemas_reportados');
  v_visita := public.ingresar_visita(p);
  update public.ordenes_trabajo
  set motivo_ingreso = v_texto->>'motivo', problemas_reportados = v_texto->>'problemas'
  where visita_id = v_visita;
  return v_visita;
end $$;

-- Corrige el motivo y los problemas mientras el vehículo no se entrega.
create function public.actualizar_ingreso_ot(p_orden uuid, p_motivo text, p_problemas text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_texto jsonb;
  v_salida timestamptz;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_texto := privado.texto_ingreso_ot(p_motivo, p_problemas);
  select v.salida into v_salida
  from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
  where o.id = p_orden for update of o;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_salida is not null then
    raise exception 'El vehículo ya se entregó; el motivo de ingreso no se corrige' using errcode = '22023';
  end if;
  update public.ordenes_trabajo
  set motivo_ingreso = v_texto->>'motivo', problemas_reportados = v_texto->>'problemas'
  where id = p_orden;
end $$;

revoke all on function public.ingresar_visita_ot(jsonb), public.actualizar_ingreso_ot(uuid, text, text)
  from public, anon, service_role;
grant execute on function public.ingresar_visita_ot(jsonb), public.actualizar_ingreso_ot(uuid, text, text)
  to authenticated;

create table public.series_cpe_erp (
  ambiente text not null check (ambiente in ('pruebas','produccion')),
  serie text not null check (serie ~ '^[BF][A-Z0-9]{3}$'),
  siguiente integer not null check (siguiente between 1 and 100000000),
  primary key (ambiente, serie)
);

create table public.cpe_ventas_erp (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null unique references public.ventas_taller(id),
  ambiente text not null,
  tipo text not null check (tipo in ('boleta','factura')),
  serie text not null,
  numero integer not null check (numero between 1 and 99999999),
  estado text not null default 'preparado' check (estado in ('preparado','enviando','pendiente','incierto','aceptado','rechazado')),
  receptor text not null check (length(receptor) between 2 and 120),
  documento text not null check ((tipo = 'factura' and documento ~ '^[0-9]{11}$') or (tipo = 'boleta' and documento ~ '^[0-9]{8}$')),
  direccion text not null check (length(direccion) <= 200 and (tipo <> 'factura' or length(direccion) >= 3)),
  fecha_emision date not null,
  actualizada timestamptz not null default now(),
  creado_por uuid not null references public.perfiles(id),
  codigo text,
  pdf text,
  xml text,
  cdr text,
  foreign key (ambiente, serie) references public.series_cpe_erp(ambiente, serie),
  unique (ambiente, serie, numero),
  check ((tipo = 'factura' and serie like 'F%') or (tipo = 'boleta' and serie like 'B%'))
);

alter table public.series_cpe_erp enable row level security;
alter table public.cpe_ventas_erp enable row level security;
revoke all on public.series_cpe_erp, public.cpe_ventas_erp from public, anon, authenticated, service_role;
grant select on public.cpe_ventas_erp to authenticated;
create policy leer_cpe_ventas on public.cpe_ventas_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_cpe_ventas after insert or update on public.cpe_ventas_erp
  for each row execute function privado.registrar_auditoria();

create function public.preparar_cpe_venta(
  p_venta uuid, p_ambiente text, p_tipo text, p_serie text, p_primer_numero integer,
  p_receptor text, p_documento text, p_direccion text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_existente public.cpe_ventas_erp;
  v_numero int;
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.anulada is not null or coalesce((
    select sum(importe) from public.ventas_taller_cobros where venta_id = p_venta
  ), 0) <> v_venta.total then
    raise exception 'La venta debe estar vigente y pagada por completo' using errcode = '22023';
  end if;
  select * into v_existente from public.cpe_ventas_erp where venta_id = p_venta;
  if found then
    if v_existente.ambiente = p_ambiente and v_existente.tipo = p_tipo and v_existente.serie = p_serie
      and v_existente.receptor = btrim(p_receptor) and v_existente.documento = btrim(p_documento)
      and v_existente.direccion = btrim(p_direccion) then return v_existente.id; end if;
    raise exception 'Ya existe un comprobante reservado para esta venta' using errcode = '22023';
  end if;
  insert into public.series_cpe_erp (ambiente, serie, siguiente)
  values (p_ambiente, p_serie, p_primer_numero) on conflict do nothing;
  update public.series_cpe_erp set siguiente = siguiente + 1
  where ambiente = p_ambiente and serie = p_serie and siguiente <= 99999999
  returning siguiente - 1 into strict v_numero;
  insert into public.cpe_ventas_erp
    (venta_id, ambiente, tipo, serie, numero, receptor, documento, direccion, fecha_emision, creado_por)
  values
    (p_venta, p_ambiente, p_tipo, p_serie, v_numero, btrim(p_receptor), btrim(p_documento),
     btrim(p_direccion), (now() at time zone 'America/Lima')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.iniciar_envio_cpe(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.cpe_ventas_erp set estado = 'enviando', actualizada = now()
  where id = p_id and estado = 'preparado' and fecha_emision = (now() at time zone 'America/Lima')::date;
  return found;
end $$;

create function public.registrar_estado_cpe(
  p_id uuid, p_estado text, p_codigo text, p_pdf text, p_xml text, p_cdr text
) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(p_estado, '') not in ('pendiente','incierto','aceptado','rechazado')
    or (p_estado = 'aceptado' and p_codigo is distinct from '0') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  update public.cpe_ventas_erp set estado = p_estado, codigo = left(p_codigo, 24),
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    actualizada = now()
  where id = p_id and estado in ('enviando','pendiente','incierto');
  return found;
end $$;

create function privado.proteger_venta_con_cpe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.anulada is not null and old.anulada is null and exists (
    select 1 from public.cpe_ventas_erp where venta_id = old.id
  ) then
    raise exception 'La venta tiene un trámite fiscal y requiere conciliación antes de anularse' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.proteger_venta_con_cpe() from public, anon, authenticated, service_role;
create trigger proteger_venta_con_cpe before update of anulada on public.ventas_taller
  for each row execute function privado.proteger_venta_con_cpe();

revoke all on function public.preparar_cpe_venta(uuid,text,text,text,integer,text,text,text),
  public.iniciar_envio_cpe(uuid), public.registrar_estado_cpe(uuid,text,text,text,text,text)
  from public, anon, authenticated, service_role;
grant execute on function public.preparar_cpe_venta(uuid,text,text,text,integer,text,text,text), public.iniciar_envio_cpe(uuid) to authenticated;
grant execute on function public.registrar_estado_cpe(uuid,text,text,text,text,text) to service_role;

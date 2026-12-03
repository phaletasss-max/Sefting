create table public.documentos_servicio (
  id uuid primary key,
  visita_id uuid not null references public.visitas(id),
  tipo text not null check (tipo in ('constancia','boleta','factura')),
  estado text generated always as (case when tipo = 'constancia' then 'interno' else 'borrador' end) stored,
  creado timestamptz not null default now(),
  creado_por uuid not null references public.perfiles(id),
  placa text not null,
  receptor text not null check (length(receptor) between 2 and 120),
  documento text check (length(documento) <= 32),
  detalle text not null check (length(detalle) between 3 and 1000),
  subtotal numeric(12,2) not null check (subtotal between 0 and 99999999.99),
  impuesto numeric(12,2) not null check (impuesto between 0 and 99999999.99),
  total numeric(12,2) generated always as (subtotal + impuesto) stored,
  check (tipo <> 'factura' or (documento is not null and documento ~ '^[0-9]{11}$'))
);

create index documentos_servicio_visita_creado on public.documentos_servicio (visita_id, creado desc);
create index documentos_servicio_creado on public.documentos_servicio (creado desc);

alter table public.documentos_servicio enable row level security;
revoke all on public.documentos_servicio from public, anon, authenticated, service_role;
grant select on public.documentos_servicio to authenticated;
create policy documentos_servicio_lectura on public.documentos_servicio for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_documentos_servicio after insert on public.documentos_servicio
  for each row execute function privado.registrar_auditoria();

create function public.registrar_documento_servicio(
  p_id uuid, p_visita uuid, p_tipo text, p_receptor text, p_documento text,
  p_detalle text, p_subtotal numeric, p_impuesto numeric
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_placa text;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if scale(p_subtotal) > 2 or scale(p_impuesto) > 2 then
    raise exception 'Importe con más de dos decimales' using errcode = '22023';
  end if;
  select ve.placa into strict v_placa
  from public.visitas vi join public.vehiculos ve on ve.id = vi.vehiculo_id
  where vi.id = p_visita;

  insert into public.documentos_servicio
    (id, visita_id, tipo, creado_por, placa, receptor, documento, detalle, subtotal, impuesto)
  values
    (p_id, p_visita, p_tipo, auth.uid(), v_placa, btrim(p_receptor),
     nullif(btrim(p_documento), ''), btrim(p_detalle), p_subtotal, p_impuesto)
  on conflict (id) do nothing returning id into v_id;

  if v_id is null then
    select id into strict v_id from public.documentos_servicio
    where id = p_id and creado_por = auth.uid() and visita_id = p_visita and tipo = p_tipo
      and receptor = btrim(p_receptor) and documento is not distinct from nullif(btrim(p_documento), '')
      and detalle = btrim(p_detalle) and subtotal = p_subtotal and impuesto = p_impuesto;
  end if;
  return v_id;
end $$;
revoke all on function public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)
  to authenticated;

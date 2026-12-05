-- PT-16.3 · Firma en pantalla táctil del cliente y del personal del taller.
--   · Cada firma es un PNG privado del bucket «evidencias» (vehiculo/<vehículo>/firma-<uuid>.png,
--     máx. 512 KB) validado y recodificado por el servidor con sharp.
--   · firmas_acta identifica al firmante: por el cliente, la persona que entrega o recibe
--     según el acta (nombre, documento y calidad); por el taller, el usuario que la registra.
--   · Una firma vigente por firmante y acta. Nada se borra: una firma equivocada se anula con
--     motivo (solo administración) y se vuelve a firmar. La firma en papel sigue siendo válida:
--     un acta sin firma digital se imprime con las líneas para firmar a mano.
--   · ingresar_visita_evidencia y entregar_visita_evidencia (PT-16.1) aceptan «firmas»;
--     registrar_firmas_acta firma un acta ya registrada (retiro sin trabajo, firma pendiente).

create table public.firmas_acta (
  id uuid primary key default gen_random_uuid(),
  acta_id uuid not null references public.actas(id),
  firmante text not null check (firmante in ('cliente', 'taller')),
  nombre text not null check (length(nombre) between 2 and 120),
  documento text check (documento is null or documento ~ '^[0-9A-Z-]{6,15}$'),
  calidad text not null check (calidad in ('propietario', 'encargado', 'conductor', 'representante', 'taller')),
  ruta text not null unique check (ruta ~ '^vehiculo/[0-9a-f-]{36}/firma-[0-9a-f-]{36}\.png$'),
  bytes integer not null check (bytes between 1 and 524288),
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id),
  anulada timestamptz,
  motivo_anulacion text,
  anulada_por uuid references public.perfiles(id),
  constraint firmas_acta_anulacion check (
    (anulada is null and motivo_anulacion is null and anulada_por is null)
    or (anulada is not null and length(btrim(motivo_anulacion)) between 5 and 240 and anulada_por is not null)
  ),
  constraint firmas_acta_calidad check ((firmante = 'taller') = (calidad = 'taller'))
);
create unique index firmas_acta_vigente on public.firmas_acta (acta_id, firmante) where anulada is null;

alter table public.firmas_acta enable row level security;
revoke all on public.firmas_acta from public, anon, authenticated, service_role;
grant select on public.firmas_acta to authenticated;
create policy firmas_acta_lectura on public.firmas_acta for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_firmas_acta after insert or update or delete on public.firmas_acta
  for each row execute function privado.registrar_auditoria();

-- p_firmas: [{firmante: 'cliente'|'taller', ruta}].
create function privado.registrar_firmas(p_acta uuid, p_firmas jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_lista jsonb := coalesce(p_firmas, '[]'::jsonb);
  v_acta public.actas;
  v_firma jsonb;
  v_firmante text;
  v_ruta text;
  v_meta jsonb;
  v_bytes bigint;
  v_nombre text;
  v_total integer := 0;
begin
  if jsonb_typeof(v_lista) <> 'array' or jsonb_array_length(v_lista) > 2 then
    raise exception 'Las firmas deben ser una lista de hasta dos' using errcode = '22023';
  end if;
  select * into v_acta from public.actas where id = p_acta;
  if not found then
    raise exception 'Acta no encontrada' using errcode = '22023';
  end if;
  for v_firma in select value from jsonb_array_elements(v_lista) loop
    if jsonb_typeof(v_firma) <> 'object' or coalesce(v_firma->>'firmante', '') not in ('cliente', 'taller') then
      raise exception 'Indica quién firma' using errcode = '22023';
    end if;
    v_firmante := v_firma->>'firmante';
    v_ruta := v_firma->>'ruta';
    if v_ruta is null or v_ruta !~ ('^vehiculo/' || v_acta.vehiculo_id || '/firma-[0-9a-f-]{36}\.png$') then
      raise exception 'La firma no corresponde a este vehículo' using errcode = '22023';
    end if;
    select o.metadata into v_meta from storage.objects o
    where o.bucket_id = 'evidencias' and o.name = v_ruta
      and coalesce(o.owner_id, o.owner::text) = auth.uid()::text;
    if not found then
      raise exception 'La firma no se guardó correctamente; vuelve a firmar' using errcode = '22023';
    end if;
    v_bytes := case when coalesce(v_meta->>'size', '') ~ '^[0-9]{1,12}$' then (v_meta->>'size')::bigint end;
    if coalesce(v_meta->>'mimetype', '') <> 'image/png' or v_bytes is null or v_bytes not between 1 and 524288 then
      raise exception 'La firma debe ser una imagen PNG de hasta 512 KB' using errcode = '22023';
    end if;
    if exists (select 1 from public.firmas_acta f where f.ruta = v_ruta) then
      raise exception 'La firma ya está registrada' using errcode = '22023';
    end if;
    if exists (select 1 from public.firmas_acta f where f.acta_id = p_acta and f.firmante = v_firmante and f.anulada is null) then
      raise exception 'El acta ya tiene la firma %; anúlala antes de volver a firmar',
        case v_firmante when 'cliente' then 'del cliente' else 'del taller' end using errcode = '22023';
    end if;
    if v_firmante = 'cliente' then
      if v_acta.firmante_nombre is null or v_acta.firmante_calidad is null then
        raise exception 'Indica el nombre y la calidad de quien firma por el cliente' using errcode = '22023';
      end if;
      insert into public.firmas_acta (acta_id, firmante, nombre, documento, calidad, ruta, bytes, registrada_por)
      values (p_acta, 'cliente', v_acta.firmante_nombre, v_acta.firmante_documento, v_acta.firmante_calidad,
        v_ruta, v_bytes, auth.uid());
    else
      select p.nombre into v_nombre from public.perfiles p where p.id = auth.uid();
      insert into public.firmas_acta (acta_id, firmante, nombre, calidad, ruta, bytes, registrada_por)
      values (p_acta, 'taller', v_nombre, 'taller', v_ruta, v_bytes, auth.uid());
    end if;
    v_total := v_total + 1;
  end loop;
  return v_total;
end $$;
revoke all on function privado.registrar_firmas(uuid, jsonb) from public, anon, authenticated, service_role;

-- Firmar en pantalla un acta ya registrada.
create function public.registrar_firmas_acta(p_visita uuid, p_tipo text, p_firmas jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_acta uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_tipo is null or p_tipo not in ('ingreso', 'salida') then
    raise exception 'Tipo de acta inválido' using errcode = '22023';
  end if;
  select a.id into v_acta from public.actas a where a.visita_id = p_visita and a.tipo = p_tipo for update;
  if not found then
    raise exception 'Acta no encontrada' using errcode = '22023';
  end if;
  if jsonb_typeof(p_firmas) is distinct from 'array' or jsonb_array_length(p_firmas) = 0 then
    raise exception 'Dibuja al menos una firma' using errcode = '22023';
  end if;
  return privado.registrar_firmas(v_acta, p_firmas);
end $$;

-- Nada se borra: la firma equivocada queda anulada con motivo (solo administración).
create function public.anular_firma_acta(p_firma uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración anula firmas' using errcode = '42501';
  end if;
  if length(v_motivo) not between 5 and 240 then
    raise exception 'Escribe el motivo de la anulación (5 a 240 caracteres)' using errcode = '22023';
  end if;
  update public.firmas_acta set anulada = now(), motivo_anulacion = v_motivo, anulada_por = auth.uid()
  where id = p_firma and anulada is null;
  if not found then
    raise exception 'Firma no encontrada o ya anulada' using errcode = '22023';
  end if;
end $$;

-- Ingreso con evidencia (reemplaza la versión de PT-16.1): fotos obligatorias y firmas opcionales.
create or replace function public.ingresar_visita_evidencia(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_visita uuid;
  v_acta uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'Datos del ingreso inválidos' using errcode = '22023';
  end if;
  v_visita := public.ingresar_visita(p - 'fotos' - 'firmas');
  perform privado.registrar_fotos(v_visita, 'ingreso', coalesce(p->'fotos', '[]'::jsonb), true);
  if coalesce(p->'firmas', '[]'::jsonb) <> '[]'::jsonb then
    select a.id into strict v_acta from public.actas a where a.visita_id = v_visita and a.tipo = 'ingreso';
    perform privado.registrar_firmas(v_acta, p->'firmas');
  end if;
  return v_visita;
end $$;

-- Salida con evidencia (reemplaza la versión de PT-16.1): fotos y firmas opcionales.
create or replace function public.entregar_visita_evidencia(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_visita uuid;
  v_acta uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or coalesce(p->>'id', '') !~ '^[0-9a-f-]{36}$' then
    raise exception 'Datos de la entrega inválidos' using errcode = '22023';
  end if;
  v_visita := (p->>'id')::uuid;
  perform public.avanzar_visita((p - 'fotos' - 'firmas') || jsonb_build_object('estado', 'entregado'));
  if coalesce(p->'fotos', '[]'::jsonb) <> '[]'::jsonb then
    perform privado.registrar_fotos(v_visita, 'salida', p->'fotos', false);
  end if;
  if coalesce(p->'firmas', '[]'::jsonb) <> '[]'::jsonb then
    select a.id into strict v_acta from public.actas a where a.visita_id = v_visita and a.tipo = 'salida';
    perform privado.registrar_firmas(v_acta, p->'firmas');
  end if;
end $$;

revoke all on function public.registrar_firmas_acta(uuid, text, jsonb), public.anular_firma_acta(uuid, text),
  public.ingresar_visita_evidencia(jsonb), public.entregar_visita_evidencia(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_firmas_acta(uuid, text, jsonb), public.anular_firma_acta(uuid, text),
  public.ingresar_visita_evidencia(jsonb), public.entregar_visita_evidencia(jsonb) to authenticated;

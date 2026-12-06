-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (9 archivos)
-- 20261207030100_evidencias_fotos.sql … 20261207030900_avanzar_visita_orden_existente.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.productividad_taller_erp(date)') is not null) then
    raise exception 'Falta una migración anterior (20261207021000_ot_productividad). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.ingresar_visita_evidencia(jsonb)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207030100_evidencias_fotos.sql
-- ---------------------------------------------------------------------

-- PT-16.1 · Fotos de evidencia de la visita en Supabase Storage privado.
--   · Bucket privado «evidencias» (máx. 8 MB, JPG y PNG). El servidor valida el contenido real
--     de cada foto con sharp, la reduce a 1600 px y la guarda como JPG sin metadatos (sin GPS).
--   · Rutas: vehiculo/<vehículo>/foto-<uuid>.jpg (las firmas de PT-16.3 usan firma-<uuid>.png).
--   · Storage: leen admin, vendedor y caja; suben admin y vendedor. No hay políticas de
--     actualización ni de borrado: una foto equivocada se anula con motivo.
--   · fotos_visita guarda los metadatos (visita, acta, momento, vista, ruta, visible al cliente)
--     y solo acepta archivos que existen en el bucket, subidos por el mismo usuario, con tipo y
--     tamaño válidos.
--   · ingresar_visita_evidencia registra el ingreso con las 5 fotos obligatorias (4 caras y
--     tablero) en una sola transacción; entregar_visita_evidencia registra la salida con sus
--     fotos (opcionales). Las funciones ingresar_visita y avanzar_visita no se modifican.
--
-- En producción: si el SQL Editor no permite crear el bucket, créalo en Storage → New bucket
-- (nombre «evidencias», privado, 8 MB, image/jpeg e image/png) y vuelve a correr el paquete.

-- ---------------------------------------------------------------- Storage
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidencias', 'evidencias', false, 8388608, array['image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy sefting_evidencias_lectura on storage.objects for select to authenticated
  using (bucket_id = 'evidencias' and (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create policy sefting_evidencias_subida on storage.objects for insert to authenticated
  with check (
    bucket_id = 'evidencias'
    and (select privado.rol_sistema()) in ('admin', 'vendedor')
    and name ~ '^vehiculo/[0-9a-f-]{36}/(foto-[0-9a-f-]{36}\.jpg|firma-[0-9a-f-]{36}\.png)$'
  );

-- ---------------------------------------------------------------- Metadatos
create table public.fotos_visita (
  id uuid primary key default gen_random_uuid(),
  visita_id uuid not null references public.visitas(id),
  acta_id uuid references public.actas(id),
  momento text not null check (momento in ('ingreso', 'avance', 'salida')),
  tipo text not null check (tipo in ('frente', 'posterior', 'izquierda', 'derecha', 'tablero', 'dano')),
  ruta text not null unique check (ruta ~ '^vehiculo/[0-9a-f-]{36}/foto-[0-9a-f-]{36}\.jpg$'),
  bytes integer not null check (bytes between 1 and 8388608),
  nota text check (nota is null or length(nota) between 1 and 200),
  visible_cliente boolean not null default false,
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id),
  anulada timestamptz,
  motivo_anulacion text,
  anulada_por uuid references public.perfiles(id),
  constraint fotos_visita_anulacion check (
    (anulada is null and motivo_anulacion is null and anulada_por is null)
    or (anulada is not null and length(btrim(motivo_anulacion)) between 5 and 240 and anulada_por is not null)
  )
);
-- Una foto vigente por vista principal al ingreso y a la salida; los detalles de daño se suman.
create unique index fotos_visita_vista_vigente on public.fotos_visita (visita_id, momento, tipo)
  where anulada is null and tipo <> 'dano' and momento <> 'avance';
create index fotos_visita_visita_idx on public.fotos_visita (visita_id, registrada);

alter table public.fotos_visita enable row level security;
revoke all on public.fotos_visita from public, anon, authenticated, service_role;
grant select on public.fotos_visita to authenticated;
create policy fotos_visita_lectura on public.fotos_visita for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_fotos_visita after insert or update or delete on public.fotos_visita
  for each row execute function privado.registrar_auditoria();

-- ---------------------------------------------------------------- Validación y registro
-- p_fotos: [{tipo, ruta, nota?, visible_cliente?}]. Con p_obligatorias, al terminar deben quedar
-- vigentes las 5 vistas principales del momento.
create function privado.registrar_fotos(p_visita uuid, p_momento text, p_fotos jsonb, p_obligatorias boolean)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_principales constant text[] := array['frente', 'posterior', 'izquierda', 'derecha', 'tablero'];
  v_nombres constant jsonb := '{"frente":"frente","posterior":"parte posterior","izquierda":"lado izquierdo","derecha":"lado derecho","tablero":"tablero","dano":"detalle de daño"}';
  v_lista jsonb := coalesce(p_fotos, '[]'::jsonb);
  v_visita public.visitas;
  v_acta uuid;
  v_foto jsonb;
  v_tipo text;
  v_ruta text;
  v_nota text;
  v_meta jsonb;
  v_bytes bigint;
  v_total integer := 0;
  v_faltan text;
begin
  if p_momento is null or p_momento not in ('ingreso', 'avance', 'salida') then
    raise exception 'Momento de la foto inválido' using errcode = '22023';
  end if;
  if jsonb_typeof(v_lista) <> 'array' then
    raise exception 'Las fotos deben ser una lista' using errcode = '22023';
  end if;
  if jsonb_array_length(v_lista) > 15 then
    raise exception 'Registra hasta 15 fotos a la vez' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = p_visita;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  if p_momento <> 'avance' then
    select a.id into v_acta from public.actas a where a.visita_id = p_visita and a.tipo = p_momento;
  end if;
  for v_foto in select value from jsonb_array_elements(v_lista) loop
    if jsonb_typeof(v_foto) <> 'object' or jsonb_typeof(v_foto->'tipo') is distinct from 'string'
       or not (v_nombres ? (v_foto->>'tipo')) then
      raise exception 'Indica qué muestra cada foto' using errcode = '22023';
    end if;
    v_tipo := v_foto->>'tipo';
    v_ruta := v_foto->>'ruta';
    v_nota := nullif(btrim(coalesce(v_foto->>'nota', '')), '');
    if v_ruta is null or v_ruta !~ ('^vehiculo/' || v_visita.vehiculo_id || '/foto-[0-9a-f-]{36}\.jpg$') then
      raise exception 'La foto de % no corresponde a este vehículo', v_nombres->>v_tipo using errcode = '22023';
    end if;
    if length(v_nota) > 200 then
      raise exception 'La nota de la foto admite hasta 200 caracteres' using errcode = '22023';
    end if;
    select o.metadata into v_meta from storage.objects o
    where o.bucket_id = 'evidencias' and o.name = v_ruta
      and coalesce(o.owner_id, o.owner::text) = auth.uid()::text;
    if not found then
      raise exception 'La foto de % no se subió correctamente; vuelve a tomarla', v_nombres->>v_tipo
        using errcode = '22023';
    end if;
    v_bytes := case when coalesce(v_meta->>'size', '') ~ '^[0-9]{1,12}$' then (v_meta->>'size')::bigint end;
    if coalesce(v_meta->>'mimetype', '') <> 'image/jpeg' or v_bytes is null or v_bytes not between 1 and 8388608 then
      raise exception 'La foto de % no es una imagen JPG válida de hasta 8 MB', v_nombres->>v_tipo
        using errcode = '22023';
    end if;
    if exists (select 1 from public.fotos_visita f where f.ruta = v_ruta) then
      raise exception 'La foto de % ya está registrada', v_nombres->>v_tipo using errcode = '22023';
    end if;
    if v_tipo <> 'dano' and p_momento <> 'avance' and exists (
      select 1 from public.fotos_visita f
      where f.visita_id = p_visita and f.momento = p_momento and f.tipo = v_tipo and f.anulada is null
    ) then
      raise exception 'Ya hay una foto vigente de %; anúlala antes de reemplazarla', v_nombres->>v_tipo
        using errcode = '22023';
    end if;
    insert into public.fotos_visita (visita_id, acta_id, momento, tipo, ruta, bytes, nota, visible_cliente, registrada_por)
    values (p_visita, v_acta, p_momento, v_tipo, v_ruta, v_bytes, v_nota,
      coalesce(v_foto->>'visible_cliente' = 'true', false), auth.uid());
    v_total := v_total + 1;
  end loop;
  if p_obligatorias then
    select string_agg(v_nombres->>x.t, ', ' order by x.o) into v_faltan
    from unnest(v_principales) with ordinality as x(t, o)
    where not exists (
      select 1 from public.fotos_visita f
      where f.visita_id = p_visita and f.momento = p_momento and f.tipo = x.t and f.anulada is null
    );
    if v_faltan is not null then
      raise exception 'Faltan fotos obligatorias: %', v_faltan using errcode = '22023';
    end if;
  end if;
  return v_total;
end $$;
revoke all on function privado.registrar_fotos(uuid, text, jsonb, boolean)
  from public, anon, authenticated, service_role;

-- Fotos agregadas después: ingreso de visitas anteriores, avance del trabajo o salida.
create function public.registrar_fotos_visita(p_visita uuid, p_momento text, p_fotos jsonb)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_estado text;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select estado into v_estado from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  if p_momento = 'avance' and v_estado not in ('aprobado', 'en_proceso', 'listo') then
    raise exception 'Las fotos de avance se registran mientras se trabaja el vehículo' using errcode = '22023';
  end if;
  if p_momento = 'salida' and v_estado not in ('listo', 'entregado') then
    raise exception 'Las fotos de salida se registran con el vehículo listo o entregado' using errcode = '22023';
  end if;
  if jsonb_typeof(p_fotos) is distinct from 'array' or jsonb_array_length(p_fotos) = 0 then
    raise exception 'Selecciona al menos una foto' using errcode = '22023';
  end if;
  return privado.registrar_fotos(p_visita, p_momento, p_fotos, false);
end $$;

-- Nada se borra: la foto equivocada queda anulada con motivo (solo administración).
create function public.anular_foto_visita(p_foto uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración anula fotos de evidencia' using errcode = '42501';
  end if;
  if length(v_motivo) not between 5 and 240 then
    raise exception 'Escribe el motivo de la anulación (5 a 240 caracteres)' using errcode = '22023';
  end if;
  update public.fotos_visita set anulada = now(), motivo_anulacion = v_motivo, anulada_por = auth.uid()
  where id = p_foto and anulada is null;
  if not found then
    raise exception 'Foto no encontrada o ya anulada' using errcode = '22023';
  end if;
end $$;

-- Si el cliente podrá ver la foto (portal del cliente, PT-25).
create function public.marcar_foto_visible(p_foto uuid, p_visible boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_visible is null then
    raise exception 'Indica si el cliente puede ver la foto' using errcode = '22023';
  end if;
  update public.fotos_visita set visible_cliente = p_visible
  where id = p_foto and anulada is null and visible_cliente is distinct from p_visible;
  if not found and not exists (select 1 from public.fotos_visita where id = p_foto and anulada is null) then
    raise exception 'Foto no encontrada o anulada' using errcode = '22023';
  end if;
end $$;

-- Ingreso con evidencia: crea la visita y su acta (ingresar_visita) y exige las 5 fotos.
create function public.ingresar_visita_evidencia(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_visita uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'Datos del ingreso inválidos' using errcode = '22023';
  end if;
  v_visita := public.ingresar_visita(p - 'fotos');
  perform privado.registrar_fotos(v_visita, 'ingreso', coalesce(p->'fotos', '[]'::jsonb), true);
  return v_visita;
end $$;

-- Salida con evidencia: registra la entrega (avanzar_visita) y las fotos de salida, si hay.
create function public.entregar_visita_evidencia(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_visita uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or coalesce(p->>'id', '') !~ '^[0-9a-f-]{36}$' then
    raise exception 'Datos de la entrega inválidos' using errcode = '22023';
  end if;
  v_visita := (p->>'id')::uuid;
  perform public.avanzar_visita((p - 'fotos') || jsonb_build_object('estado', 'entregado'));
  if coalesce(p->'fotos', '[]'::jsonb) <> '[]'::jsonb then
    perform privado.registrar_fotos(v_visita, 'salida', p->'fotos', false);
  end if;
end $$;

revoke all on function public.registrar_fotos_visita(uuid, text, jsonb), public.anular_foto_visita(uuid, text),
  public.marcar_foto_visible(uuid, boolean), public.ingresar_visita_evidencia(jsonb),
  public.entregar_visita_evidencia(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.registrar_fotos_visita(uuid, text, jsonb), public.anular_foto_visita(uuid, text),
  public.marcar_foto_visible(uuid, boolean), public.ingresar_visita_evidencia(jsonb),
  public.entregar_visita_evidencia(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207030200_firmas_acta.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207030300_clientes_contacto.sql
-- ---------------------------------------------------------------------

-- PT-27.1 · Datos de contacto y etiquetas del cliente.
--   · clientes: whatsapp (celular peruano guardado con prefijo 51: 519XXXXXXXX), correo,
--     direccion, notas_internas y etiquetas (frecuente, flota, moroso y las que se creen).
--   · actualizar_contacto_cliente valida y normaliza; actualizar_cliente (nombre, documento,
--     teléfono, estado) no cambia. Las columnas nuevas quedan auditadas por el trigger existente.

alter table public.clientes
  add column whatsapp text,
  add column correo text,
  add column direccion text,
  add column notas_internas text,
  add column etiquetas text[] not null default '{}',
  add constraint clientes_contacto check (
    (whatsapp is null or whatsapp ~ '^519[0-9]{8}$')
    and (correo is null or (length(correo) <= 120 and correo ~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$'))
    and (direccion is null or length(direccion) between 3 and 200)
    and (notas_internas is null or length(notas_internas) between 1 and 1000)
    and cardinality(etiquetas) <= 10
  );
create index clientes_etiquetas_idx on public.clientes using gin (etiquetas);

-- Etiquetas en minúsculas, sin repetir, de 2 a 30 letras, números, espacios o guiones.
create function privado.normalizar_etiquetas(p text[]) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v_resultado text[] := '{}';
  v_etiqueta text;
begin
  foreach v_etiqueta in array coalesce(p, '{}') loop
    v_etiqueta := lower(regexp_replace(btrim(coalesce(v_etiqueta, '')), '\s+', ' ', 'g'));
    continue when v_etiqueta = '';
    if v_etiqueta !~ '^[a-z0-9áéíóúüñ][a-z0-9áéíóúüñ -]{1,29}$' then
      raise exception 'Etiqueta inválida: usa de 2 a 30 letras, números o guiones' using errcode = '22023';
    end if;
    if not v_etiqueta = any (v_resultado) then
      v_resultado := v_resultado || v_etiqueta;
    end if;
  end loop;
  if cardinality(v_resultado) > 10 then
    raise exception 'Asigna hasta 10 etiquetas por cliente' using errcode = '22023';
  end if;
  return v_resultado;
end $$;
revoke all on function privado.normalizar_etiquetas(text[]) from public, anon, authenticated, service_role;

create function public.actualizar_contacto_cliente(
  p_id uuid, p_whatsapp text, p_correo text, p_direccion text, p_notas text, p_etiquetas text[]
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_whatsapp text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g');
  v_correo text := lower(nullif(btrim(coalesce(p_correo, '')), ''));
  v_direccion text := nullif(btrim(coalesce(p_direccion, '')), '');
  v_notas text := nullif(btrim(coalesce(p_notas, '')), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clientes where id = p_id) then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  if v_whatsapp ~ '^9[0-9]{8}$' then
    v_whatsapp := '51' || v_whatsapp;
  end if;
  if v_whatsapp <> '' and v_whatsapp !~ '^519[0-9]{8}$' then
    raise exception 'WhatsApp inválido: escribe el celular de 9 dígitos con el prefijo 51' using errcode = '22023';
  end if;
  if v_correo is not null and (length(v_correo) > 120 or v_correo !~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$') then
    raise exception 'Correo inválido' using errcode = '22023';
  end if;
  if length(v_direccion) not between 3 and 200 then
    raise exception 'La dirección debe tener de 3 a 200 caracteres' using errcode = '22023';
  end if;
  if length(v_notas) > 1000 then
    raise exception 'Las notas internas admiten hasta 1000 caracteres' using errcode = '22023';
  end if;
  update public.clientes set
    whatsapp = nullif(v_whatsapp, ''),
    correo = v_correo,
    direccion = v_direccion,
    notas_internas = v_notas,
    etiquetas = privado.normalizar_etiquetas(p_etiquetas)
  where id = p_id;
end $$;

-- Etiquetas en uso, para el filtro del listado.
create function public.etiquetas_clientes() returns table(etiqueta text, clientes bigint)
language sql stable security definer set search_path = '' as $$
  select e, count(*) from public.clientes c, unnest(c.etiquetas) e
  where privado.rol_sistema() in ('admin', 'vendedor', 'caja')
  group by e order by e
$$;

revoke all on function public.actualizar_contacto_cliente(uuid, text, text, text, text, text[]),
  public.etiquetas_clientes() from public, anon, authenticated, service_role;
grant execute on function public.actualizar_contacto_cliente(uuid, text, text, text, text, text[]),
  public.etiquetas_clientes() to authenticated;

-- ---------------------------------------------------------------------
-- 20261207030400_vehiculos_datos_tecnicos.sql
-- ---------------------------------------------------------------------

-- PT-27.3 · Datos técnicos del vehículo: versión, motor, combustible y transmisión.
--   · actualizar_ficha_vehiculo corrige desde la ficha los datos técnicos y descriptivos
--     (año, color, VIN). La placa, el propietario y el kilometraje siguen sus propios flujos.
--   · registrar_vehiculo no cambia: el alta guarda los datos técnicos con esta función a
--     continuación. Los cambios quedan auditados por el trigger existente de vehiculos.

alter table public.vehiculos
  add column version text,
  add column motor text,
  add column combustible text,
  add column transmision text,
  add constraint vehiculos_datos_tecnicos check (
    (version is null or length(version) between 1 and 60)
    and (motor is null or length(motor) between 1 and 60)
    and (combustible is null or combustible in ('gasolina', 'diesel', 'glp', 'gnv', 'hibrido', 'electrico'))
    and (transmision is null or transmision in ('mecanica', 'automatica', 'cvt'))
  );

create function public.actualizar_ficha_vehiculo(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_version text := nullif(btrim(coalesce(p->>'version', '')), '');
  v_motor text := nullif(btrim(coalesce(p->>'motor', '')), '');
  v_combustible text := nullif(btrim(coalesce(p->>'combustible', '')), '');
  v_transmision text := nullif(btrim(coalesce(p->>'transmision', '')), '');
  v_color text := nullif(btrim(coalesce(p->>'color', '')), '');
  v_vin text := nullif(upper(btrim(coalesce(p->>'vin', ''))), '');
  v_anio text := nullif(btrim(coalesce(p->>'anio', '')), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'Datos del vehículo inválidos' using errcode = '22023';
  end if;
  if not exists (select 1 from public.vehiculos where id = p_id) then
    raise exception 'Vehículo no encontrado' using errcode = '22023';
  end if;
  if length(v_version) > 60 or length(v_motor) > 60 then
    raise exception 'La versión y el motor admiten hasta 60 caracteres' using errcode = '22023';
  end if;
  if v_combustible is not null and v_combustible not in ('gasolina', 'diesel', 'glp', 'gnv', 'hibrido', 'electrico') then
    raise exception 'Combustible inválido' using errcode = '22023';
  end if;
  if v_transmision is not null and v_transmision not in ('mecanica', 'automatica', 'cvt') then
    raise exception 'Transmisión inválida' using errcode = '22023';
  end if;
  if v_anio is not null and (v_anio !~ '^[0-9]{4}$' or v_anio::int not between 1900 and 2100) then
    raise exception 'Año inválido' using errcode = '22023';
  end if;
  if length(v_color) > 40 or length(v_vin) > 40 then
    raise exception 'El color y el VIN admiten hasta 40 caracteres' using errcode = '22023';
  end if;
  update public.vehiculos set
    version = v_version, motor = v_motor, combustible = v_combustible, transmision = v_transmision,
    anio = v_anio::int, color = v_color, vin = v_vin
  where id = p_id;
end $$;

revoke all on function public.actualizar_ficha_vehiculo(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.actualizar_ficha_vehiculo(uuid, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207030500_propietarios_vehiculo.sql
-- ---------------------------------------------------------------------

-- PT-27.4 · Varios propietarios por vehículo.
--   · propietarios_vehiculo guarda quién tiene el vehículo y desde/hasta cuándo: el propietario
--     principal (persona o empresa de flota) y, vigentes a la vez, conductores o encargados.
--   · vehiculos.cliente_id sigue siendo el propietario principal actual: las visitas nuevas,
--     los mantenimientos y los listados no cambian.
--   · Para que un cambio de propietario conserve el historial, las visitas y mantenimientos
--     dejan de exigir que su cliente sea el propietario actual (llave compuesta contra
--     vehiculos) y pasan a llaves simples a vehiculos y clientes. Cada visita conserva el
--     cliente que la trajo; un trigger exige que las visitas nuevas sean del propietario actual.
--   · Nada se borra: el vínculo se cierra con fecha «hasta» y motivo.

create table public.propietarios_vehiculo (
  id uuid primary key default gen_random_uuid(),
  vehiculo_id uuid not null references public.vehiculos(id),
  cliente_id uuid not null references public.clientes(id),
  relacion text not null default 'propietario' check (relacion in ('propietario', 'conductor', 'encargado')),
  principal boolean not null default false,
  desde date not null default ((now() at time zone 'America/Lima')::date),
  hasta date,
  motivo_fin text check (motivo_fin is null or length(motivo_fin) between 3 and 300),
  registrado timestamptz not null default now(),
  registrado_por uuid references public.perfiles(id),
  check (hasta is null or hasta >= desde),
  check (not principal or relacion = 'propietario')
);
create unique index propietarios_vehiculo_principal on public.propietarios_vehiculo(vehiculo_id)
  where principal and hasta is null;
create unique index propietarios_vehiculo_vigente on public.propietarios_vehiculo(vehiculo_id, cliente_id)
  where hasta is null;
create index propietarios_vehiculo_cliente_idx on public.propietarios_vehiculo(cliente_id);

-- El propietario actual de cada vehículo pasa a ser su principal, desde su primera visita.
insert into public.propietarios_vehiculo (vehiculo_id, cliente_id, relacion, principal, desde)
select v.id, v.cliente_id, 'propietario', true,
  coalesce(
    (select min((x.ingreso at time zone 'America/Lima')::date) from public.visitas x where x.vehiculo_id = v.id),
    (now() at time zone 'America/Lima')::date
  )
from public.vehiculos v;

alter table public.propietarios_vehiculo enable row level security;
revoke all on public.propietarios_vehiculo from public, anon, authenticated, service_role;
grant select on public.propietarios_vehiculo to authenticated;
create policy propietarios_vehiculo_lectura on public.propietarios_vehiculo for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_propietarios_vehiculo after insert or update or delete on public.propietarios_vehiculo
  for each row execute function privado.registrar_auditoria();

-- Las visitas y mantenimientos ya no se atan al propietario actual del vehículo.
-- Solo llave a vehiculos: otra llave a clientes haría de visitas (con su unique de visita,
-- vehículo y cliente) una tabla puente para la API y volvería ambiguos los embeds
-- vehiculos→clientes. Los clientes no se borran y el trigger valida el cliente al crear.
alter table public.visitas
  drop constraint visitas_vehiculo_id_cliente_id_fkey,
  add constraint visitas_vehiculo_fkey foreign key (vehiculo_id) references public.vehiculos(id);
alter table public.mantenimientos
  drop constraint mantenimientos_vehiculo_cliente_fkey,
  add constraint mantenimientos_vehiculo_fkey foreign key (vehiculo_id) references public.vehiculos(id);

-- Lo que garantizaba la llave compuesta al crear: la visita es del propietario actual.
create function privado.visita_del_propietario() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.cliente_id is distinct from (select v.cliente_id from public.vehiculos v where v.id = new.vehiculo_id) then
    raise exception 'La visita debe ser del propietario actual del vehículo' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.visita_del_propietario() from public, anon, authenticated, service_role;
create trigger visitas_del_propietario before insert or update of vehiculo_id, cliente_id on public.visitas
  for each row execute function privado.visita_del_propietario();

-- Todo vehículo nuevo (registro o importación) nace con su propietario principal.
create function privado.propietario_inicial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.propietarios_vehiculo (vehiculo_id, cliente_id, relacion, principal, registrado_por)
  values (new.id, new.cliente_id, 'propietario', true,
    (select p.id from public.perfiles p where p.id = auth.uid()));
  return new;
end $$;
revoke all on function privado.propietario_inicial() from public, anon, authenticated, service_role;
create trigger vehiculos_propietario_inicial after insert on public.vehiculos
  for each row execute function privado.propietario_inicial();

create function privado.validar_vinculo(p_cliente uuid, p_desde date) returns date
language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  if p_cliente is null or not exists (select 1 from public.clientes c where c.id = p_cliente and c.activo) then
    raise exception 'Elige un cliente activo' using errcode = '22023';
  end if;
  if p_desde is not null and (not isfinite(p_desde) or p_desde > v_hoy) then
    raise exception 'La fecha no puede ser futura' using errcode = '22023';
  end if;
  return coalesce(p_desde, v_hoy);
end $$;
revoke all on function privado.validar_vinculo(uuid, date) from public, anon, authenticated, service_role;

-- Reemplaza al propietario principal: cierra el vínculo anterior y conserva el historial.
create function public.cambiar_propietario_vehiculo(
  p_vehiculo uuid, p_cliente uuid, p_desde date, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_vehiculo public.vehiculos;
  v_actual public.propietarios_vehiculo;
  v_desde date;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_vehiculo from public.vehiculos where id = p_vehiculo for update;
  if not found then
    raise exception 'Vehículo no encontrado' using errcode = '22023';
  end if;
  v_desde := privado.validar_vinculo(p_cliente, p_desde);
  if p_cliente = v_vehiculo.cliente_id then
    raise exception 'Ese cliente ya es el propietario principal' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 300 then
    raise exception 'Indica el motivo del cambio (compraventa, flota, corrección…)' using errcode = '22023';
  end if;
  if exists (select 1 from public.visitas x where x.vehiculo_id = p_vehiculo and x.salida is null) then
    raise exception 'Entrega la visita abierta antes de cambiar el propietario' using errcode = '22023';
  end if;
  select * into v_actual from public.propietarios_vehiculo
    where vehiculo_id = p_vehiculo and principal and hasta is null for update;
  if found and v_desde < v_actual.desde then
    raise exception 'La fecha del cambio no puede ser anterior a la del propietario actual (%)',
      to_char(v_actual.desde, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  update public.propietarios_vehiculo set hasta = v_desde, motivo_fin = v_motivo
    where vehiculo_id = p_vehiculo and hasta is null and (principal or cliente_id = p_cliente);
  insert into public.propietarios_vehiculo (vehiculo_id, cliente_id, relacion, principal, desde, registrado_por)
  values (p_vehiculo, p_cliente, 'propietario', true, v_desde, auth.uid())
  returning id into v_id;
  update public.vehiculos set cliente_id = p_cliente where id = p_vehiculo;
  return v_id;
end $$;

-- Agrega a quien maneja o tiene a cargo el vehículo (p. ej. el conductor de una flota).
create function public.vincular_cliente_vehiculo(
  p_vehiculo uuid, p_cliente uuid, p_relacion text, p_desde date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_desde date;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vehiculos where id = p_vehiculo) then
    raise exception 'Vehículo no encontrado' using errcode = '22023';
  end if;
  if coalesce(p_relacion, '') not in ('conductor', 'encargado') then
    raise exception 'Elige si es conductor o encargado' using errcode = '22023';
  end if;
  v_desde := privado.validar_vinculo(p_cliente, p_desde);
  perform 1 from public.vehiculos where id = p_vehiculo for update;
  if exists (
    select 1 from public.propietarios_vehiculo
    where vehiculo_id = p_vehiculo and cliente_id = p_cliente and hasta is null
  ) then
    raise exception 'Ese cliente ya está vinculado al vehículo' using errcode = '22023';
  end if;
  if (select count(*) from public.propietarios_vehiculo where vehiculo_id = p_vehiculo and hasta is null) >= 20 then
    raise exception 'El vehículo ya tiene 20 personas vinculadas' using errcode = '22023';
  end if;
  insert into public.propietarios_vehiculo (vehiculo_id, cliente_id, relacion, principal, desde, registrado_por)
  values (p_vehiculo, p_cliente, p_relacion, false, v_desde, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Cierra el vínculo de un conductor o encargado; el principal solo se reemplaza.
create function public.desvincular_cliente_vehiculo(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.propietarios_vehiculo;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v from public.propietarios_vehiculo where id = p_id for update;
  if not found or v.hasta is not null then
    raise exception 'Vínculo no encontrado o ya cerrado' using errcode = '22023';
  end if;
  if v.principal then
    raise exception 'El propietario principal se reemplaza con «Cambiar propietario»' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 300 then
    raise exception 'Indica el motivo para cerrar el vínculo' using errcode = '22023';
  end if;
  update public.propietarios_vehiculo
    set hasta = greatest(v.desde, (now() at time zone 'America/Lima')::date), motivo_fin = v_motivo
    where id = p_id;
end $$;

revoke all on function public.cambiar_propietario_vehiculo(uuid, uuid, date, text),
  public.vincular_cliente_vehiculo(uuid, uuid, text, date),
  public.desvincular_cliente_vehiculo(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.cambiar_propietario_vehiculo(uuid, uuid, date, text),
  public.vincular_cliente_vehiculo(uuid, uuid, text, date),
  public.desvincular_cliente_vehiculo(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207030600_vehiculos_vencimientos.sql
-- ---------------------------------------------------------------------

-- PT-27.5 · Vencimiento del SOAT y de la revisión técnica en el vehículo.
--   · actualizar_vencimientos_vehiculo registra ambas fechas desde la ficha (admin y vendedor).
--   · alertas_vehiculos junta, para el tablero del taller, los SOAT y revisiones técnicas que
--     vencen dentro de p_dias (o ya vencieron) con los mantenimientos programados que tocan en
--     ese plazo por fecha o que ya llegaron a su kilometraje.

alter table public.vehiculos
  add column soat_vence date,
  add column revision_tecnica_vence date,
  add constraint vehiculos_vencimientos check (
    (soat_vence is null or soat_vence between date '2000-01-01' and date '2100-12-31')
    and (revision_tecnica_vence is null or revision_tecnica_vence between date '2000-01-01' and date '2100-12-31')
  );
create index vehiculos_soat_vence_idx on public.vehiculos(soat_vence) where soat_vence is not null;
create index vehiculos_revision_vence_idx on public.vehiculos(revision_tecnica_vence)
  where revision_tecnica_vence is not null;

create function public.actualizar_vencimientos_vehiculo(p_id uuid, p_soat date, p_revision date)
returns void language plpgsql security definer set search_path = '' as $$
declare v_limite date := (now() at time zone 'America/Lima')::date + 1100;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.vehiculos where id = p_id) then
    raise exception 'Vehículo no encontrado' using errcode = '22023';
  end if;
  if p_soat is not null and (not isfinite(p_soat) or p_soat < date '2000-01-01' or p_soat > v_limite) then
    raise exception 'La fecha de vencimiento del SOAT no es válida' using errcode = '22023';
  end if;
  if p_revision is not null and (not isfinite(p_revision) or p_revision < date '2000-01-01' or p_revision > v_limite) then
    raise exception 'La fecha de vencimiento de la revisión técnica no es válida' using errcode = '22023';
  end if;
  update public.vehiculos set soat_vence = p_soat, revision_tecnica_vence = p_revision where id = p_id;
end $$;

-- tipo: soat | revision_tecnica | mantenimiento. dias: días hasta el vencimiento (negativo si
-- ya venció; null si el mantenimiento es solo por kilometraje).
create function public.alertas_vehiculos(p_dias integer)
returns table (
  tipo text, vehiculo_id uuid, placa text, cliente text, detalle text, vence date, dias integer,
  mantenimiento_id uuid
) language plpgsql stable security definer set search_path = '' as $$
declare v_hoy date := (now() at time zone 'America/Lima')::date;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_dias is null or p_dias not between 1 and 90 then
    raise exception 'El plazo de alertas debe estar entre 1 y 90 días' using errcode = '22023';
  end if;
  return query
  select a.tipo, a.vehiculo_id, a.placa, a.cliente, a.detalle, a.vence, (a.vence - v_hoy)::integer, a.mantenimiento_id
  from (
    select 'soat'::text tipo, v.id vehiculo_id, v.placa, c.nombre cliente,
      'SOAT'::text detalle, v.soat_vence vence, null::uuid mantenimiento_id
    from public.vehiculos v join public.clientes c on c.id = v.cliente_id
    where v.soat_vence <= v_hoy + p_dias
    union all
    select 'revision_tecnica', v.id, v.placa, c.nombre, 'Revisión técnica', v.revision_tecnica_vence, null
    from public.vehiculos v join public.clientes c on c.id = v.cliente_id
    where v.revision_tecnica_vence <= v_hoy + p_dias
    union all
    select 'mantenimiento', v.id, v.placa, c.nombre,
      m.descripcion || case when m.proximo_km is not null
        then ' · a los ' || to_char(m.proximo_km, 'FM999G999G999') || ' km (hoy ' ||
          to_char(v.kilometraje, 'FM999G999G999') || ' km)' else '' end,
      m.proxima_fecha, m.id
    from public.mantenimientos m
    join public.vehiculos v on v.id = m.vehiculo_id
    join public.clientes c on c.id = v.cliente_id
    where m.estado = 'programado'
      and (m.proxima_fecha <= v_hoy + p_dias or m.proximo_km <= v.kilometraje)
  ) a
  order by a.vence nulls first, a.placa, a.tipo
  limit 300;
end $$;

revoke all on function public.actualizar_vencimientos_vehiculo(uuid, date, date),
  public.alertas_vehiculos(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.actualizar_vencimientos_vehiculo(uuid, date, date),
  public.alertas_vehiculos(integer)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207030700_mantenimiento_al_entregar.sql
-- ---------------------------------------------------------------------

-- PT-17.1 · Programar el siguiente mantenimiento al entregar el vehículo.
--   · intervalos_mantenimiento: catálogo de servicios con su intervalo por kilometraje y/o meses
--     (lo administra el admin). Trae solo el caso del PT: cambio de aceite cada 5 000 km; los
--     demás intervalos los define el taller.
--   · propuesta_mantenimiento(visita) busca la palabra clave de cada intervalo activo en el
--     trabajo de la visita (orden de trabajo y líneas de sus cotizaciones aprobadas o
--     convertidas) y propone el siguiente mantenimiento por kilometraje y fecha.
--   · entregar_visita_evidencia (propia de PT-16) acepta «mantenimiento»: {detalle, proximo_km,
--     proxima_fecha} y lo programa en la misma transacción de la entrega.

create table public.intervalos_mantenimiento (
  id uuid primary key default gen_random_uuid(),
  servicio text not null check (length(servicio) between 2 and 80),
  palabra_clave text not null check (palabra_clave ~ '^[a-z0-9ñ ]{3,40}$'),
  km integer check (km between 100 and 200000),
  meses integer check (meses between 1 and 60),
  activo boolean not null default true,
  actualizado timestamptz not null default now(),
  check (km is not null or meses is not null)
);
create unique index intervalos_mantenimiento_clave on public.intervalos_mantenimiento(palabra_clave) where activo;

alter table public.intervalos_mantenimiento enable row level security;
revoke all on public.intervalos_mantenimiento from public, anon, authenticated, service_role;
grant select on public.intervalos_mantenimiento to authenticated;
create policy intervalos_mantenimiento_lectura on public.intervalos_mantenimiento for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create trigger auditoria_intervalos_mantenimiento after insert or update or delete on public.intervalos_mantenimiento
  for each row execute function privado.registrar_auditoria();

insert into public.intervalos_mantenimiento (servicio, palabra_clave, km) values ('Cambio de aceite', 'aceite', 5000);

create function privado.texto_busqueda(p text) returns text
language sql immutable set search_path = '' as $$
  select translate(lower(coalesce(p, '')), 'áéíóúü', 'aeiouu');
$$;
revoke all on function privado.texto_busqueda(text) from public, anon, authenticated, service_role;

-- Crea (p_id null) o corrige un intervalo; desactivarlo lo saca de las propuestas sin borrarlo.
create function public.guardar_intervalo_mantenimiento(
  p_id uuid, p_servicio text, p_palabra_clave text, p_km integer, p_meses integer, p_activo boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_servicio text := btrim(coalesce(p_servicio, ''));
  v_clave text := privado.texto_busqueda(btrim(coalesce(p_palabra_clave, '')));
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_servicio) not between 2 and 80 then
    raise exception 'Escribe el nombre del servicio (2 a 80 caracteres)' using errcode = '22023';
  end if;
  if v_clave !~ '^[a-z0-9ñ ]{3,40}$' then
    raise exception 'La palabra clave debe tener de 3 a 40 letras o números' using errcode = '22023';
  end if;
  if p_km is null and p_meses is null then
    raise exception 'Indica el intervalo en kilómetros, en meses o ambos' using errcode = '22023';
  end if;
  if p_km is not null and p_km not between 100 and 200000 then
    raise exception 'El intervalo en kilómetros debe estar entre 100 y 200 000' using errcode = '22023';
  end if;
  if p_meses is not null and p_meses not between 1 and 60 then
    raise exception 'El intervalo en meses debe estar entre 1 y 60' using errcode = '22023';
  end if;
  if coalesce(p_activo, true) and exists (
    select 1 from public.intervalos_mantenimiento
    where activo and palabra_clave = v_clave and id is distinct from p_id
  ) then
    raise exception 'Ya hay un intervalo activo con la palabra clave «%»', v_clave using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.intervalos_mantenimiento (servicio, palabra_clave, km, meses, activo)
    values (v_servicio, v_clave, p_km, p_meses, coalesce(p_activo, true))
    returning id into v_id;
  else
    update public.intervalos_mantenimiento
      set servicio = v_servicio, palabra_clave = v_clave, km = p_km, meses = p_meses,
        activo = coalesce(p_activo, true), actualizado = now()
      where id = p_id
      returning id into v_id;
    if v_id is null then
      raise exception 'Intervalo no encontrado' using errcode = '22023';
    end if;
  end if;
  return v_id;
end $$;

-- {detalle, intervalo_km, meses, proximo_km, proxima_fecha} o null si ningún intervalo aplica.
create function public.propuesta_mantenimiento(p_visita uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_texto text;
  v_km integer;
  v_meses integer;
  v_detalle text;
  v_base integer;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_visita from public.visitas where id = p_visita;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  select privado.texto_busqueda(concat_ws(' ',
      (select o.descripcion from public.ordenes_trabajo o where o.visita_id = p_visita),
      (select string_agg(l.descripcion, ' ')
         from public.cotizaciones_erp c join public.cotizacion_lineas_erp l on l.cotizacion_id = c.id
        where c.visita_id = p_visita and c.estado in ('aprobada', 'convertida'))))
    into v_texto;
  select string_agg(i.servicio, ', ' order by i.servicio), min(i.km), min(i.meses)
    into v_detalle, v_km, v_meses
  from public.intervalos_mantenimiento i
  where i.activo and v_texto like '%' || i.palabra_clave || '%';
  if v_detalle is null then
    return null;
  end if;
  select greatest(v.kilometraje, v_visita.kilometraje) into v_base
    from public.vehiculos v where v.id = v_visita.vehiculo_id;
  return jsonb_build_object(
    'detalle', v_detalle,
    'intervalo_km', v_km,
    'meses', v_meses,
    'proximo_km', v_base + v_km,
    'proxima_fecha', case when v_meses is not null
      then ((now() at time zone 'America/Lima')::date + make_interval(months => v_meses))::date end
  );
end $$;

-- Igual que en 20261207030200, más el mantenimiento opcional que se programa al entregar.
create or replace function public.entregar_visita_evidencia(p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_visita uuid;
  v_acta uuid;
  v_vehiculo public.vehiculos;
  v_mant jsonb := p->'mantenimiento';
  v_detalle text;
  v_km integer;
  v_fecha date;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' or coalesce(p->>'id', '') !~ '^[0-9a-f-]{36}$' then
    raise exception 'Datos de la entrega inválidos' using errcode = '22023';
  end if;
  if v_mant is not null and jsonb_typeof(v_mant) not in ('object', 'null') then
    raise exception 'Datos del siguiente mantenimiento inválidos' using errcode = '22023';
  end if;
  v_visita := (p->>'id')::uuid;
  perform public.avanzar_visita((p - 'fotos' - 'firmas' - 'mantenimiento') || jsonb_build_object('estado', 'entregado'));
  if coalesce(p->'fotos', '[]'::jsonb) <> '[]'::jsonb then
    perform privado.registrar_fotos(v_visita, 'salida', p->'fotos', false);
  end if;
  if coalesce(p->'firmas', '[]'::jsonb) <> '[]'::jsonb then
    select a.id into strict v_acta from public.actas a where a.visita_id = v_visita and a.tipo = 'salida';
    perform privado.registrar_firmas(v_acta, p->'firmas');
  end if;

  if jsonb_typeof(v_mant) = 'object' then
    v_detalle := btrim(coalesce(v_mant->>'detalle', ''));
    if length(v_detalle) not between 2 and 1000 then
      raise exception 'Describe el siguiente mantenimiento' using errcode = '22023';
    end if;
    if coalesce(v_mant->>'proximo_km', '') !~ '^[0-9]{0,7}$' then
      raise exception 'Kilometraje del siguiente mantenimiento inválido' using errcode = '22023';
    end if;
    if coalesce(v_mant->>'proxima_fecha', '') !~ '^([0-9]{4}-[0-9]{2}-[0-9]{2})?$' then
      raise exception 'Fecha del siguiente mantenimiento inválida' using errcode = '22023';
    end if;
    v_km := nullif(v_mant->>'proximo_km', '')::integer;
    v_fecha := nullif(v_mant->>'proxima_fecha', '')::date;
    if v_km is null and v_fecha is null then
      raise exception 'Indica el kilometraje o la fecha del siguiente mantenimiento' using errcode = '22023';
    end if;
    select v.* into v_vehiculo from public.vehiculos v join public.visitas x on x.vehiculo_id = v.id
      where x.id = v_visita;
    if v_km is not null and v_km <= v_vehiculo.kilometraje then
      raise exception 'El kilometraje del siguiente mantenimiento debe ser mayor al de salida (% km)',
        v_vehiculo.kilometraje using errcode = '22023';
    end if;
    if v_fecha is not null and v_fecha <= (now() at time zone 'America/Lima')::date then
      raise exception 'La fecha del siguiente mantenimiento debe ser posterior a hoy' using errcode = '22023';
    end if;
    perform public.programar_mantenimiento_vehiculo(v_vehiculo.id, v_visita, v_detalle, v_km, v_fecha);
  end if;
end $$;

revoke all on function public.guardar_intervalo_mantenimiento(uuid, text, text, integer, integer, boolean),
  public.propuesta_mantenimiento(uuid), public.entregar_visita_evidencia(jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_intervalo_mantenimiento(uuid, text, text, integer, integer, boolean),
  public.propuesta_mantenimiento(uuid), public.entregar_visita_evidencia(jsonb)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207030800_ingreso_ot_evidencia.sql
-- ---------------------------------------------------------------------

-- Une PT-21.1 (motivo de ingreso en la orden de trabajo) con PT-16.1/16.3 (fotos y firmas).
--   · El formulario de ingreso llama a ingresar_visita_evidencia, que creaba la visita con
--     ingresar_visita y dejaba la orden sin motivo. Ahora la crea con ingresar_visita_ot: el
--     motivo de ingreso es obligatorio y los problemas reportados quedan en la orden.
--   · Todo sigue en una transacción: si faltan fotos o una firma es inválida, no queda ni visita
--     ni orden.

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
  v_visita := public.ingresar_visita_ot(p - 'fotos' - 'firmas');
  perform privado.registrar_fotos(v_visita, 'ingreso', coalesce(p->'fotos', '[]'::jsonb), true);
  if coalesce(p->'firmas', '[]'::jsonb) <> '[]'::jsonb then
    select a.id into strict v_acta from public.actas a where a.visita_id = v_visita and a.tipo = 'ingreso';
    perform privado.registrar_firmas(v_acta, p->'firmas');
  end if;
  return v_visita;
end $$;

revoke all on function public.ingresar_visita_evidencia(jsonb) from public, anon, service_role;
grant execute on function public.ingresar_visita_evidencia(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207030900_avanzar_visita_orden_existente.sql
-- ---------------------------------------------------------------------

-- Une PT-03.2 (avanzar_visita exige cotización aprobada) con PT-21.1 (la orden nace con el ingreso).
--   · Desde PT-21.1 la orden ya existe cuando se asigna el mecánico: el trigger
--     ordenes_trabajo_numero convierte el insert de avanzar_visita en la actualización de esa
--     orden y cancela el insert. Por eso «found» quedaba falso y avanzar_visita rechazaba la
--     asignación con «No se pudo generar la orden».
--   · Esta versión es la de 20261206000400 con una sola diferencia: comprueba que la orden de la
--     visita quedó con el mecánico asignado, en lugar de mirar «found».

create or replace function public.avanzar_visita(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  visita public.visitas;
  rol text;
  siguiente text;
  km integer;
  asignado uuid;
  garantia integer;
  v_acta jsonb;
  v_cotizacion uuid;
  v_subtotal numeric;
  v_descripcion text;
begin
  rol := coalesce(privado.rol_sistema(), '');
  if rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Operación no autorizada' using errcode = '42501';
  end if;
  select * into strict visita from public.visitas where id = (p->>'id')::uuid for no key update;
  siguiente := p->>'estado';
  if rol = 'mecanico' and (visita.operador_id is distinct from auth.uid() or siguiente is distinct from 'listo') then
    raise exception 'Operación no autorizada' using errcode = '42501';
  end if;

  if siguiente = 'cotizado' and visita.estado = 'ingresado' then
    if exists (
      select 1 from public.cotizaciones_erp q
      where q.visita_id = visita.id and not q.presupuesto_global and q.reemplazada_por is null
        and q.estado in ('enviada', 'aprobada', 'convertida')
    ) then
      raise exception 'La visita ya tiene una cotización con líneas. Gestiona esa cotización desde su detalle' using errcode = '22023';
    end if;
    v_descripcion := btrim(p->>'descripcion');
    if coalesce(length(v_descripcion), 0) not between 2 and 1000 then
      raise exception 'Descripción inválida' using errcode = '22023';
    end if;
    if coalesce(p->>'subtotal', '') !~ '^[0-9]{1,10}(\.[0-9]+)?$' then
      raise exception 'Revisa el subtotal del presupuesto' using errcode = '22023';
    end if;
    v_subtotal := round((p->>'subtotal')::numeric, 2);
    if v_subtotal > 8474576271.17 then
      raise exception 'El subtotal del presupuesto está fuera de rango' using errcode = '22023';
    end if;
    insert into public.cotizaciones_erp (
      origen, visita_id, vehiculo_id, cliente_id, vendedor_id, estado, presupuesto_global
    ) values ('taller', visita.id, visita.vehiculo_id, visita.cliente_id, auth.uid(), 'enviada', true)
      returning id into v_cotizacion;
    insert into public.cotizacion_lineas_erp (cotizacion_id, orden, descripcion, cantidad, unidad, precio_unitario, afectacion)
    values (v_cotizacion, 1, v_descripcion, 1, 'NIU', round(v_subtotal * 1.18, 2), 'gravado');
    perform privado.recalcular_cotizacion(v_cotizacion);
  elsif siguiente = 'aprobado' and visita.estado = 'cotizado' then
    update public.cotizaciones_erp set estado = 'aprobada'
    where visita_id = visita.id and presupuesto_global and estado = 'enviada';
    if not found then raise exception 'Registra la aprobación desde el detalle de la cotización' using errcode = '22023'; end if;
  elsif siguiente = 'en_proceso' and visita.estado = 'aprobado' then
    if coalesce(length(trim(p->>'instrucciones')), 0) not between 2 and 1000 then
      raise exception 'Instrucciones inválidas' using errcode = '22023';
    end if;
    asignado := (p->>'operador_id')::uuid;
    garantia := coalesce((p->>'garantia_dias')::int, 0);
    if not exists(select 1 from public.perfiles p_mech where p_mech.id = asignado and p_mech.activo and p_mech.rol = 'mecanico') then
      raise exception 'Operador inválido' using errcode = '22023';
    end if;
    if not exists (
      select 1 from public.cotizaciones_erp q where q.visita_id = visita.id
        and ((q.presupuesto_global and q.estado = 'aprobada' and visita.cotizacion_aprobada_id is null)
          or (q.id = visita.cotizacion_aprobada_id and q.estado in ('aprobada', 'convertida')))
    ) then
      raise exception 'La visita necesita una cotización aprobada antes de generar la orden' using errcode = '22023';
    end if;
    insert into public.ordenes_trabajo (visita_id, vehiculo_id, cliente_id, operador_id, descripcion, placa, garantia_dias)
    select visita.id, visita.vehiculo_id, visita.cliente_id, asignado, trim(p->>'instrucciones'), v.placa, garantia
    from public.vehiculos v where v.id = visita.vehiculo_id;
    if not exists (select 1 from public.ordenes_trabajo o where o.visita_id = visita.id and o.operador_id = asignado) then
      raise exception 'No se pudo generar la orden para el vehículo de la visita' using errcode = '22023';
    end if;
    update public.visitas set operador_id = asignado where id = visita.id;
  elsif siguiente = 'listo' and visita.estado = 'en_proceso' then
    update public.ordenes_trabajo set finalizada = now() where visita_id = visita.id;
  elsif siguiente = 'entregado' and visita.estado = 'listo' then
    km := (p->>'kilometraje')::int;
    if km is null or km < visita.kilometraje then raise exception 'Kilometraje inválido' using errcode = '22023'; end if;
    v_acta := privado.datos_acta(p, 'salida');
    insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, combustible, observaciones,
      revision, firmante_nombre, firmante_documento, firmante_calidad, conforme, observacion_cliente, registrada_por)
    values (visita.id, visita.vehiculo_id, visita.cliente_id, 'salida', km, v_acta->>'combustible', left(coalesce(p->>'observaciones',''),2000),
      v_acta->'revision', v_acta->>'firmante_nombre', v_acta->>'firmante_documento', v_acta->>'firmante_calidad',
      (v_acta->>'conforme')::boolean, v_acta->>'observacion_cliente', auth.uid());
    update public.vehiculos set kilometraje = km where id = visita.vehiculo_id;
    update public.ordenes_trabajo set garantia_hasta = (now() at time zone 'America/Lima')::date + garantia_dias
    where visita_id = visita.id and garantia_dias > 0;
    update public.visitas set salida = now() where id = visita.id;
  else
    raise exception 'Transición inválida' using errcode = '22023';
  end if;
  update public.visitas set estado = siguiente where id = visita.id;
end $$;

revoke all on function public.avanzar_visita(jsonb) from public, anon, service_role;
grant execute on function public.avanzar_visita(jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- Registro en el historial de migraciones de Supabase (si existe)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  create temp table _migraciones_sefting (v text, n text) on commit drop;
  insert into _migraciones_sefting values
      ('20261207030100','evidencias_fotos'),
      ('20261207030200','firmas_acta'),
      ('20261207030300','clientes_contacto'),
      ('20261207030400','vehiculos_datos_tecnicos'),
      ('20261207030500','propietarios_vehiculo'),
      ('20261207030600','vehiculos_vencimientos'),
      ('20261207030700','mantenimiento_al_entregar'),
      ('20261207030800','ingreso_ot_evidencia'),
      ('20261207030900','avanzar_visita_orden_existente');
  if exists (select 1 from information_schema.columns
             where table_schema = 'supabase_migrations'
               and table_name = 'schema_migrations' and column_name = 'name') then
    execute 'insert into supabase_migrations.schema_migrations (version, name)
             select v, n from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  else
    execute 'insert into supabase_migrations.schema_migrations (version)
             select v from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  end if;
end $$;

commit;

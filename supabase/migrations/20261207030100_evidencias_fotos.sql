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

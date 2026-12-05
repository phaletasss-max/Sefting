-- PT-11.1 · Datos de la empresa y logo editables desde Configuración → Empresa.
--
-- La fila 'config-empresa' de public.empresa sigue siendo la única fuente de los datos de
-- la empresa: la web pública y los PDF la leen por empresa_publica (getCompany) y por las
-- funciones que ya la consultan (acta_visita_erp, documento_venta_erp).
--
-- El logo se guarda en la base como PNG ya normalizado por el servidor, no en Storage:
-- funciona igual en PGlite, en un Supabase de pruebas y en producción sin crear buckets
-- ni claves, y un logo pesa menos de 1 MB. Nada se borra: un logo nuevo deja al anterior
-- como no vigente y «volver al logo de respaldo» solo retira el vigente; entonces los PDF
-- usan el archivo public/media/logo-sefting.webp del repositorio.

alter table public.empresa
  add column telefono_secundario text,
  add column cuentas_bancarias text,
  add column actualizado timestamptz;

-- Dígito verificador de SUNAT (mismo cálculo que rucValido en src/lib/sistema/empresa-datos.ts).
create function privado.ruc_valido(p text) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_pesos constant int[] := array[5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  v_suma int := 0;
begin
  if p is null or p !~ '^(10|15|16|17|20)[0-9]{9}$' then
    return false;
  end if;
  for i in 1..10 loop
    v_suma := v_suma + substr(p, i, 1)::int * v_pesos[i];
  end loop;
  return (11 - v_suma % 11) % 10 = substr(p, 11, 1)::int;
end $$;
revoke all on function privado.ruc_valido(text) from public, anon, authenticated, service_role;

create table public.empresa_logos (
  id uuid primary key default gen_random_uuid(),
  contenido bytea not null
    check (octet_length(contenido) between 67 and 1048576
      and substring(contenido from 1 for 8) = '\x89504e470d0a1a0a'::bytea),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  ancho integer not null check (ancho between 16 and 2000),
  alto integer not null check (alto between 16 and 2000),
  vigente boolean not null default true,
  subido_por uuid not null references public.perfiles(id),
  subido timestamptz not null default now(),
  retirado timestamptz,
  retirado_por uuid references public.perfiles(id),
  motivo_retiro text check (motivo_retiro is null or length(motivo_retiro) between 3 and 300),
  check (vigente = (retirado is null))
);
create unique index empresa_logos_un_vigente on public.empresa_logos ((true)) where vigente;

alter table public.empresa_logos enable row level security;
revoke all on public.empresa_logos from public, anon, authenticated, service_role;
-- El historial se consulta sin la imagen; la imagen solo sale por empresa_logo_publico.
grant select (id, sha256, ancho, alto, vigente, subido_por, subido, retirado, retirado_por, motivo_retiro)
  on public.empresa_logos to authenticated;
create policy empresa_logos_lectura on public.empresa_logos for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');

-- Igual que privado.registrar_auditoria, pero sin copiar la imagen a la auditoría.
create function privado.auditar_logo_empresa() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), tg_table_name, coalesce(new.id, old.id), tg_op,
    case when tg_op <> 'INSERT' then to_jsonb(old) - 'contenido' end,
    case when tg_op <> 'DELETE' then to_jsonb(new) - 'contenido' end);
  return coalesce(new, old);
end $$;
revoke all on function privado.auditar_logo_empresa() from public, anon, authenticated, service_role;
create trigger auditoria_empresa_logos after insert or update or delete on public.empresa_logos
  for each row execute function privado.auditar_logo_empresa();

-- Logo vigente para los PDF y la web. El logo ya es público (sale en la web y en cada
-- comprobante), así que se publica como empresa_publica: vista de proyección fija con los
-- derechos de su dueño, solo lectura para anon. prepararLogo() de
-- src/lib/sistema/documentos-venta/logo.ts la consulta primero por sha256 y solo baja la
-- imagen cuando cambió. Sin filas = se usa el logo de respaldo.
create view public.empresa_logo_publico with (security_barrier = true) as
  select l.sha256, l.ancho, l.alto,
    translate(encode(l.contenido, 'base64'), E'\n\r', '') as png_base64
  from public.empresa_logos l where l.vigente;
revoke all on public.empresa_logo_publico from public, anon, authenticated, service_role;
grant select on public.empresa_logo_publico to anon, authenticated;

-- Datos de la empresa para pantallas y PDF (cualquier rol del sistema).
create function public.empresa_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return (
    select jsonb_build_object(
      'nombre', e.nombre, 'nombre_comercial', e.nombre_comercial, 'ruc', e.ruc,
      'direccion', e.direccion, 'ciudad', e.ciudad, 'telefono', e.telefono,
      'telefono_secundario', e.telefono_secundario, 'whatsapp', e.whatsapp, 'email', e.email,
      'rubro', e.rubro, 'eslogan', e.eslogan, 'cuentas_bancarias', e.cuentas_bancarias,
      'regimen_tributario', e.regimen_tributario, 'actualizado', e.actualizado,
      'logo', (
        select jsonb_build_object('id', l.id, 'ancho', l.ancho, 'alto', l.alto,
          'bytes', octet_length(l.contenido), 'subido', l.subido)
        from public.empresa_logos l where l.vigente
      ))
    from public.empresa e where e.legacy_id = 'config-empresa'
  );
end $$;

create function public.actualizar_empresa_erp(p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_antes public.empresa;
  v_despues public.empresa;
  v_texto text;
  v jsonb := '{}'::jsonb;
  v_campo record;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_datos) is distinct from 'object' then
    raise exception 'Datos de la empresa inválidos' using errcode = '22023';
  end if;
  for v_campo in
    select * from (values
      ('nombre', 3, 200, 'Escribe la razón social (3 a 200 caracteres)'),
      ('nombre_comercial', 2, 120, 'Escribe el nombre comercial (2 a 120 caracteres)'),
      ('ruc', 11, 11, 'Escribe el RUC de 11 dígitos'),
      ('direccion', 5, 250, 'Escribe la dirección fiscal (5 a 250 caracteres)'),
      ('ciudad', 2, 120, 'Escribe la ciudad (2 a 120 caracteres)'),
      ('telefono', 6, 20, 'Escribe el teléfono principal'),
      ('telefono_secundario', 0, 20, 'El teléfono secundario tiene hasta 20 caracteres'),
      ('whatsapp', 11, 11, 'Escribe el WhatsApp con 51 y los 9 dígitos del celular'),
      ('email', 6, 120, 'Escribe el correo de la empresa'),
      ('rubro', 2, 120, 'Escribe el rubro (2 a 120 caracteres)'),
      ('eslogan', 2, 160, 'Escribe el eslogan que se muestra en la web (2 a 160 caracteres)'),
      ('cuentas_bancarias', 0, 600, 'Las cuentas bancarias tienen hasta 600 caracteres')
    ) c(campo, minimo, maximo, mensaje)
  loop
    if p_datos ? v_campo.campo and jsonb_typeof(p_datos -> v_campo.campo) not in ('string', 'null') then
      raise exception '%', v_campo.mensaje using errcode = '22023';
    end if;
    v_texto := regexp_replace(coalesce(p_datos ->> v_campo.campo, ''), '^\s+|\s+$', '', 'g');
    if v_campo.campo <> 'cuentas_bancarias' then
      v_texto := regexp_replace(v_texto, '\s+', ' ', 'g');
    end if;
    if length(v_texto) not between v_campo.minimo and v_campo.maximo then
      raise exception '%', v_campo.mensaje using errcode = '22023';
    end if;
    v := v || jsonb_build_object(v_campo.campo, v_texto);
  end loop;

  if not privado.ruc_valido(v ->> 'ruc') then
    raise exception 'El RUC no es válido: revisa los 11 dígitos' using errcode = '22023';
  end if;
  if v ->> 'telefono' !~ '^\+?[0-9][0-9 ()-]{5,19}$'
     or (v ->> 'telefono_secundario' <> '' and v ->> 'telefono_secundario' !~ '^\+?[0-9][0-9 ()-]{5,19}$') then
    raise exception 'Los teléfonos solo llevan números, espacios, guiones o paréntesis' using errcode = '22023';
  end if;
  if v ->> 'whatsapp' !~ '^519[0-9]{8}$' then
    raise exception 'Escribe el WhatsApp con 51 y los 9 dígitos del celular' using errcode = '22023';
  end if;
  if v ->> 'email' !~ '^[^@\s]+@[^@\s]+\.[A-Za-z]{2,}$' then
    raise exception 'Escribe un correo válido' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(202612070500);
  select * into v_antes from public.empresa where legacy_id = 'config-empresa' for update;
  if found then
    update public.empresa set
      nombre = v ->> 'nombre', nombre_comercial = v ->> 'nombre_comercial', ruc = v ->> 'ruc',
      direccion = v ->> 'direccion', ciudad = v ->> 'ciudad', telefono = v ->> 'telefono',
      telefono_secundario = nullif(v ->> 'telefono_secundario', ''), whatsapp = v ->> 'whatsapp',
      email = lower(v ->> 'email'), rubro = v ->> 'rubro', eslogan = v ->> 'eslogan',
      cuentas_bancarias = nullif(v ->> 'cuentas_bancarias', ''), actualizado = now()
    where legacy_id = 'config-empresa'
    returning * into v_despues;
  else
    insert into public.empresa (legacy_id, nombre, nombre_comercial, ruc, direccion, ciudad, telefono,
      telefono_secundario, whatsapp, email, rubro, eslogan, cuentas_bancarias, actualizado)
    values ('config-empresa', v ->> 'nombre', v ->> 'nombre_comercial', v ->> 'ruc', v ->> 'direccion',
      v ->> 'ciudad', v ->> 'telefono', nullif(v ->> 'telefono_secundario', ''), v ->> 'whatsapp',
      lower(v ->> 'email'), v ->> 'rubro', v ->> 'eslogan', nullif(v ->> 'cuentas_bancarias', ''), now())
    returning * into v_despues;
  end if;
  -- empresa no tiene columna id: se audita a mano con el mismo registro_id que usa
  -- actualizar_regimen_tributario.
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'empresa', md5('config-empresa')::uuid,
    case when v_antes.legacy_id is null then 'INSERT' else 'UPDATE' end,
    case when v_antes.legacy_id is not null then to_jsonb(v_antes) end, to_jsonb(v_despues));
  return public.empresa_erp();
end $$;

-- Recibe el PNG ya normalizado por el servidor (en base64) y lo deja vigente.
create function public.registrar_logo_empresa_erp(p_png_base64 text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_png bytea;
  v_ancho bigint;
  v_alto bigint;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_png_base64 is null or length(p_png_base64) > 1400000
     or p_png_base64 !~ '^[A-Za-z0-9+/\s]+={0,2}\s*$' then
    raise exception 'El logo debe ser una imagen de hasta 1 MB' using errcode = '22023';
  end if;
  v_png := decode(regexp_replace(p_png_base64, '\s', '', 'g'), 'base64');
  if octet_length(v_png) not between 67 and 1048576
     or substring(v_png from 1 for 8) <> '\x89504e470d0a1a0a'::bytea
     or substring(v_png from 13 for 4) <> '\x49484452'::bytea then
    raise exception 'El logo debe ser una imagen PNG válida de hasta 1 MB' using errcode = '22023';
  end if;
  -- Ancho y alto del encabezado IHDR del PNG.
  v_ancho := (get_byte(v_png, 16)::bigint << 24) + (get_byte(v_png, 17) << 16)
    + (get_byte(v_png, 18) << 8) + get_byte(v_png, 19);
  v_alto := (get_byte(v_png, 20)::bigint << 24) + (get_byte(v_png, 21) << 16)
    + (get_byte(v_png, 22) << 8) + get_byte(v_png, 23);
  if v_ancho not between 16 and 2000 or v_alto not between 16 and 2000 then
    raise exception 'El logo debe medir entre 16 y 2000 píxeles por lado' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(202612070501);
  update public.empresa_logos set vigente = false, retirado = now(), retirado_por = auth.uid(),
    motivo_retiro = 'Reemplazado por un logo nuevo'
  where vigente;
  insert into public.empresa_logos (contenido, sha256, ancho, alto, subido_por)
  values (v_png, encode(sha256(v_png), 'hex'), v_ancho::integer, v_alto::integer, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Retira el logo vigente: los PDF vuelven al logo de respaldo del repositorio.
create function public.retirar_logo_empresa_erp(p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := regexp_replace(coalesce(p_motivo, ''), '^\s+|\s+$', '', 'g');
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 300 then
    raise exception 'Escribe el motivo (3 a 300 caracteres)' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(202612070501);
  update public.empresa_logos set vigente = false, retirado = now(), retirado_por = auth.uid(),
    motivo_retiro = v_motivo
  where vigente;
  if not found then
    raise exception 'No hay un logo cargado: ya se usa el logo de respaldo' using errcode = '22023';
  end if;
end $$;

revoke all on function public.empresa_erp() from public, anon, service_role;
revoke all on function public.actualizar_empresa_erp(jsonb) from public, anon, service_role;
revoke all on function public.registrar_logo_empresa_erp(text) from public, anon, service_role;
revoke all on function public.retirar_logo_empresa_erp(text) from public, anon, service_role;
grant execute on function public.empresa_erp() to authenticated;
grant execute on function public.actualizar_empresa_erp(jsonb) to authenticated;
grant execute on function public.registrar_logo_empresa_erp(text) to authenticated;
grant execute on function public.retirar_logo_empresa_erp(text) to authenticated;

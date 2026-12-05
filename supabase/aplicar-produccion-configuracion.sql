-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (5 archivos)
-- 20261207050000_configuracion_empresa.sql … 20261207050400_exportaciones_erp.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.aprobar_cotizacion(uuid,text,text)') is not null and exists (select 1 from information_schema.columns where table_schema='public' and table_name='visitas' and column_name='cotizacion_aprobada_id')) then
    raise exception 'Falta una migración anterior (20261206000400_cotizacion_visita). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.actualizar_empresa_erp(jsonb)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207050000_configuracion_empresa.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207050100_parametros_erp.sql
-- ---------------------------------------------------------------------

-- PT-11.3 · Series y parámetros del ERP, editables desde Configuración → Parámetros.
--
-- Una sola fila en public.parametros_erp. Lo que guarda:
--   * vigencia_cotizacion_dias: días de vigencia que propone una cotización nueva.
--   * descuento_maximo_porcentaje: tope general de descuento (null = sin tope general;
--     sigue valiendo perfiles.max_descuento de cada usuario). PT-29 lo usará para pedir
--     aprobación sobre ese porcentaje.
--   * metodo_costeo: se elige una sola vez y queda fijo (estándar §4: promedio ponderado móvil).
--   * medios_pago: formas de pago activas (privado.medio_pago_activo las consulta).
--   * serie_*: series de comprobantes que usa la emisión electrónica; null = la de la
--     variable de entorno CPE_SERIE_* de siempre. Deben estar dadas de alta en el PSE.
-- El IGV (18 %) no es un parámetro: lo fija la ley y lo calculan las funciones de venta y
-- cotización; hacerlo variable requiere una decisión del negocio y del contador.

create table public.parametros_erp (
  id uuid primary key default gen_random_uuid(),
  unica boolean not null default true unique check (unica),
  vigencia_cotizacion_dias integer not null default 7 check (vigencia_cotizacion_dias between 1 and 365),
  descuento_maximo_porcentaje numeric(5,2)
    check (descuento_maximo_porcentaje is null or descuento_maximo_porcentaje between 0 and 100),
  metodo_costeo text check (metodo_costeo in ('promedio_ponderado')),
  metodo_costeo_fijado timestamptz,
  metodo_costeo_fijado_por uuid references public.perfiles(id),
  medios_pago text[] not null default array['efectivo', 'tarjeta', 'transferencia', 'billetera']
    check (cardinality(medios_pago) between 1 and 4
      and medios_pago <@ array['efectivo', 'tarjeta', 'transferencia', 'billetera']),
  serie_factura text check (serie_factura ~ '^F[A-Z0-9]{3}$'),
  serie_boleta text check (serie_boleta ~ '^B[A-Z0-9]{3}$'),
  serie_nc_factura text check (serie_nc_factura ~ '^F[A-Z0-9]{3}$'),
  serie_nc_boleta text check (serie_nc_boleta ~ '^B[A-Z0-9]{3}$'),
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id),
  check ((metodo_costeo is null) = (metodo_costeo_fijado is null)),
  check (serie_nc_factura is distinct from serie_factura or serie_factura is null),
  check (serie_nc_boleta is distinct from serie_boleta or serie_boleta is null)
);
insert into public.parametros_erp default values;

alter table public.parametros_erp enable row level security;
revoke all on public.parametros_erp from public, anon, authenticated, service_role;
grant select on public.parametros_erp to authenticated;
create policy parametros_erp_lectura on public.parametros_erp for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_parametros_erp after insert or update or delete on public.parametros_erp
  for each row execute function privado.registrar_auditoria();

-- Ayudas para otras funciones (no se exponen).
create function privado.vigencia_cotizacion_dias() returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select p.vigencia_cotizacion_dias from public.parametros_erp p), 7)
$$;
create function privado.medio_pago_activo(p_medio text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select p_medio = any(p.medios_pago) from public.parametros_erp p), true)
$$;
revoke all on function privado.vigencia_cotizacion_dias() from public, anon, authenticated, service_role;
revoke all on function privado.medio_pago_activo(text) from public, anon, authenticated, service_role;

-- Parámetros para pantallas y formularios (cualquier rol del sistema). Las series y sus
-- correlativos solo los ve el administrador.
create function public.parametros_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v public.parametros_erp;
begin
  if v_rol is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v from public.parametros_erp;
  return jsonb_build_object(
    'vigencia_cotizacion_dias', coalesce(v.vigencia_cotizacion_dias, 7),
    'descuento_maximo_porcentaje', v.descuento_maximo_porcentaje,
    'metodo_costeo', v.metodo_costeo,
    'metodo_costeo_fijado', v.metodo_costeo_fijado,
    'medios_pago', to_jsonb(coalesce(v.medios_pago, array['efectivo', 'tarjeta', 'transferencia', 'billetera'])),
    'igv_porcentaje', 18,
    'actualizado', v.actualizado,
    'series', case when v_rol = 'admin' then jsonb_build_object(
      'factura', v.serie_factura, 'boleta', v.serie_boleta,
      'nc_factura', v.serie_nc_factura, 'nc_boleta', v.serie_nc_boleta) end,
    'correlativos', case when v_rol = 'admin' then coalesce((
      select jsonb_agg(jsonb_build_object('ambiente', s.ambiente, 'serie', s.serie,
        'siguiente', s.siguiente,
        'emitidos', (select count(*) from public.cpe_ventas_erp c
          where c.ambiente = s.ambiente and c.serie = s.serie))
        order by s.ambiente, s.serie)
      from public.series_cpe_erp s), '[]'::jsonb) end
  );
end $$;

create function public.actualizar_parametros_erp(p_datos jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_vigencia integer;
  v_descuento numeric;
  v_medios text[];
  v_series jsonb := '{}'::jsonb;
  v_serie text;
  v_campo record;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_datos) is distinct from 'object' then
    raise exception 'Parámetros inválidos' using errcode = '22023';
  end if;
  if coalesce(p_datos ->> 'vigencia_cotizacion_dias', '') !~ '^[0-9]{1,3}$'
     or (p_datos ->> 'vigencia_cotizacion_dias')::integer not between 1 and 365 then
    raise exception 'La vigencia de las cotizaciones va de 1 a 365 días' using errcode = '22023';
  end if;
  v_vigencia := (p_datos ->> 'vigencia_cotizacion_dias')::integer;
  if coalesce(p_datos ->> 'descuento_maximo_porcentaje', '') <> '' then
    if p_datos ->> 'descuento_maximo_porcentaje' !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$'
       or (p_datos ->> 'descuento_maximo_porcentaje')::numeric > 100 then
      raise exception 'El tope de descuento va de 0 a 100 %%' using errcode = '22023';
    end if;
    v_descuento := (p_datos ->> 'descuento_maximo_porcentaje')::numeric;
  end if;
  if jsonb_typeof(p_datos -> 'medios_pago') is distinct from 'array' then
    raise exception 'Elige al menos una forma de pago' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_medios
  from jsonb_array_elements_text(p_datos -> 'medios_pago') m;
  if cardinality(v_medios) = 0 then
    raise exception 'Elige al menos una forma de pago' using errcode = '22023';
  end if;
  if not v_medios <@ array['efectivo', 'tarjeta', 'transferencia', 'billetera'] then
    raise exception 'Forma de pago desconocida' using errcode = '22023';
  end if;
  for v_campo in
    select * from (values
      ('serie_factura', '^F[A-Z0-9]{3}$', 'La serie de facturas tiene 4 caracteres y empieza con F (ej. F001)'),
      ('serie_boleta', '^B[A-Z0-9]{3}$', 'La serie de boletas tiene 4 caracteres y empieza con B (ej. B001)'),
      ('serie_nc_factura', '^F[A-Z0-9]{3}$', 'La serie de notas de crédito de facturas empieza con F (ej. FC01)'),
      ('serie_nc_boleta', '^B[A-Z0-9]{3}$', 'La serie de notas de crédito de boletas empieza con B (ej. BC01)')
    ) c(campo, patron, mensaje)
  loop
    v_serie := upper(btrim(coalesce(p_datos ->> v_campo.campo, '')));
    if v_serie <> '' and v_serie !~ v_campo.patron then
      raise exception '%', v_campo.mensaje using errcode = '22023';
    end if;
    v_series := v_series || jsonb_build_object(v_campo.campo, nullif(v_serie, ''));
  end loop;
  if v_series ->> 'serie_nc_factura' = v_series ->> 'serie_factura'
     or v_series ->> 'serie_nc_boleta' = v_series ->> 'serie_boleta' then
    raise exception 'Las notas de crédito necesitan una serie distinta a la del comprobante' using errcode = '22023';
  end if;

  update public.parametros_erp set
    vigencia_cotizacion_dias = v_vigencia,
    descuento_maximo_porcentaje = v_descuento,
    medios_pago = v_medios,
    serie_factura = v_series ->> 'serie_factura',
    serie_boleta = v_series ->> 'serie_boleta',
    serie_nc_factura = v_series ->> 'serie_nc_factura',
    serie_nc_boleta = v_series ->> 'serie_nc_boleta',
    actualizado = now(), actualizado_por = auth.uid()
  where unica;
  return public.parametros_erp();
end $$;

-- El método de costeo se elige una vez y no se cambia a mitad del ejercicio (estándar §4).
create function public.fijar_metodo_costeo_erp(p_metodo text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_actual text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_metodo, '') not in ('promedio_ponderado') then
    raise exception 'Método de costeo inválido: el ERP usa promedio ponderado móvil' using errcode = '22023';
  end if;
  select metodo_costeo into v_actual from public.parametros_erp where unica for update;
  if v_actual is not null then
    raise exception 'El método de costeo ya está fijado y no se puede cambiar' using errcode = '22023';
  end if;
  update public.parametros_erp set metodo_costeo = p_metodo, metodo_costeo_fijado = now(),
    metodo_costeo_fijado_por = auth.uid(), actualizado = now(), actualizado_por = auth.uid()
  where unica;
  return public.parametros_erp();
end $$;

-- Da de alta una serie con su primer número (p. ej. para seguir la numeración que ya
-- llevaba el PSE) o adelanta su correlativo. Nunca lo retrocede: un número repetido sería
-- rechazado por SUNAT.
create function public.registrar_serie_cpe_erp(p_ambiente text, p_serie text, p_siguiente integer)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_serie text := upper(btrim(coalesce(p_serie, '')));
  v_antes public.series_cpe_erp;
  v_despues public.series_cpe_erp;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_ambiente, '') not in ('pruebas', 'produccion') then
    raise exception 'Elige el ambiente: pruebas o producción' using errcode = '22023';
  end if;
  if v_serie !~ '^[BF][A-Z0-9]{3}$' then
    raise exception 'La serie tiene 4 caracteres y empieza con F (facturas) o B (boletas)' using errcode = '22023';
  end if;
  if p_siguiente is null or p_siguiente not between 1 and 99999999 then
    raise exception 'El siguiente número va de 1 a 99999999' using errcode = '22023';
  end if;
  select * into v_antes from public.series_cpe_erp
  where ambiente = p_ambiente and serie = v_serie for update;
  if found then
    if p_siguiente < v_antes.siguiente then
      raise exception 'El correlativo de % ya va en %: no se puede retroceder', v_serie, v_antes.siguiente
        using errcode = '22023';
    end if;
    update public.series_cpe_erp set siguiente = p_siguiente
    where ambiente = p_ambiente and serie = v_serie returning * into v_despues;
  else
    insert into public.series_cpe_erp (ambiente, serie, siguiente)
    values (p_ambiente, v_serie, p_siguiente) returning * into v_despues;
  end if;
  -- series_cpe_erp no tiene columna id: se audita a mano.
  insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
  values (auth.uid(), 'series_cpe_erp', md5(p_ambiente || ':' || v_serie)::uuid,
    case when v_antes.serie is null then 'INSERT' else 'UPDATE' end,
    case when v_antes.serie is not null then to_jsonb(v_antes) end, to_jsonb(v_despues));
  return to_jsonb(v_despues);
end $$;

revoke all on function public.parametros_erp() from public, anon, service_role;
revoke all on function public.actualizar_parametros_erp(jsonb) from public, anon, service_role;
revoke all on function public.fijar_metodo_costeo_erp(text) from public, anon, service_role;
revoke all on function public.registrar_serie_cpe_erp(text, text, integer) from public, anon, service_role;
grant execute on function public.parametros_erp() to authenticated;
grant execute on function public.actualizar_parametros_erp(jsonb) to authenticated;
grant execute on function public.fijar_metodo_costeo_erp(text) to authenticated;
grant execute on function public.registrar_serie_cpe_erp(text, text, integer) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207050200_catalogos_editables.sql
-- ---------------------------------------------------------------------

-- PT-11.4 · Catálogos editables desde Configuración → Catálogos.
--
--   * checklist_puntos: plantillas de lista de control. «revision_acta» trae los 13 puntos
--     base del acta (fijos: los PDF los imprimen en su cuadrícula) y el administrador agrega
--     puntos nuevos sin programar; «control_calidad» queda lista para PT-23.
--     privado.revision_acta pasa a exigir los puntos activos de la plantilla y guarda en el
--     acta el nombre de los puntos agregados («adicionales»), para que el PDF los imprima
--     igual aunque luego se renombren o desactiven.
--   * productos.tiempo_estandar_min: tiempo estándar de cada servicio (PT-22 lo usará en
--     las tareas de la OT), editable con el precio en guardar_servicio_catalogo_erp.
--   * categorias_producto: lista administrada de categorías; renombrar una categoría
--     corrige todos los productos que la usan.
-- Nada se borra: los puntos y categorías se desactivan.

-- ------------------------------------------------------------ Listas de control
create table public.checklist_puntos (
  id uuid primary key default gen_random_uuid(),
  plantilla text not null check (plantilla in ('revision_acta', 'control_calidad')),
  clave text not null check (clave ~ '^[a-z][a-z0-9_]{1,39}$'),
  etiqueta text not null check (length(etiqueta) between 2 and 80),
  orden integer not null default 1000 check (orden between 0 and 9999),
  activo boolean not null default true,
  base boolean not null default false,
  creado timestamptz not null default now(),
  creado_por uuid references public.perfiles(id),
  actualizado timestamptz,
  actualizado_por uuid references public.perfiles(id),
  unique (plantilla, clave),
  check (not base or activo)
);
insert into public.checklist_puntos (plantilla, clave, etiqueta, orden, base)
select 'revision_acta', p.clave, p.etiqueta, p.orden * 10, true
from (values
  (1, 'pintura', 'Pintura y carrocería'), (2, 'parabrisas', 'Parabrisas'),
  (3, 'lunas', 'Lunas y ventanas'), (4, 'espejos', 'Espejos'), (5, 'luces', 'Faros y luces'),
  (6, 'aros', 'Aros'), (7, 'tapas', 'Tapas de aro'), (8, 'llantas', 'Llantas'),
  (9, 'repuesto', 'Llanta de repuesto'), (10, 'herramientas', 'Gata y llave de ruedas'),
  (11, 'plumillas', 'Plumillas'), (12, 'radio', 'Radio o pantalla'), (13, 'tapiz', 'Tapiz y asientos')
) p(orden, clave, etiqueta);

alter table public.checklist_puntos enable row level security;
revoke all on public.checklist_puntos from public, anon, authenticated, service_role;
grant select on public.checklist_puntos to authenticated;
create policy checklist_puntos_lectura on public.checklist_puntos for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_checklist_puntos after insert or update or delete on public.checklist_puntos
  for each row execute function privado.registrar_auditoria();

-- Alta (p_id null) o edición de un punto agregado. Los puntos base no se editan.
create function public.guardar_punto_checklist_erp(
  p_id uuid, p_plantilla text, p_etiqueta text, p_orden integer, p_activo boolean
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_etiqueta text := regexp_replace(btrim(coalesce(p_etiqueta, '')), '\s+', ' ', 'g');
  v_actual public.checklist_puntos;
  v_clave text;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_plantilla, '') not in ('revision_acta', 'control_calidad') then
    raise exception 'Elige la lista: revisión del acta o control de calidad' using errcode = '22023';
  end if;
  if length(v_etiqueta) not between 2 and 80 then
    raise exception 'Escribe el nombre del punto (2 a 80 caracteres)' using errcode = '22023';
  end if;
  if p_orden is null or p_orden not between 0 and 9999 then
    raise exception 'El orden va de 0 a 9999' using errcode = '22023';
  end if;
  if p_activo is null then
    raise exception 'Indica si el punto está activo' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(202612070502);
  if exists (select 1 from public.checklist_puntos c
             where c.plantilla = p_plantilla and lower(c.etiqueta) = lower(v_etiqueta)
               and c.id is distinct from p_id) then
    raise exception 'Ya existe un punto llamado «%» en esta lista', v_etiqueta using errcode = '22023';
  end if;

  if p_id is not null then
    select * into v_actual from public.checklist_puntos where id = p_id for update;
    if not found or v_actual.plantilla <> p_plantilla then
      raise exception 'El punto no existe' using errcode = '22023';
    end if;
    if v_actual.base then
      raise exception 'Los puntos base del acta son fijos: agrega uno nuevo' using errcode = '22023';
    end if;
    update public.checklist_puntos set etiqueta = v_etiqueta, orden = p_orden, activo = p_activo,
      actualizado = now(), actualizado_por = auth.uid()
    where id = p_id;
    return p_id;
  end if;

  if (select count(*) from public.checklist_puntos c where c.plantilla = p_plantilla and c.activo) >= 40 then
    raise exception 'La lista ya tiene 40 puntos activos: desactiva alguno antes de agregar otro'
      using errcode = '22023';
  end if;
  -- Clave estable a partir del nombre (no cambia si luego se renombra).
  v_clave := left(btrim(regexp_replace(lower(translate(v_etiqueta, 'áéíóúüñÁÉÍÓÚÜÑ', 'aeiouunaeiouun')),
    '[^a-z0-9]+', '_', 'g'), '_'), 30);
  if v_clave !~ '^[a-z]' then
    v_clave := 'p_' || v_clave;
  end if;
  if length(v_clave) < 2 then
    v_clave := 'punto';
  end if;
  if exists (select 1 from public.checklist_puntos c where c.plantilla = p_plantilla and c.clave = v_clave) then
    v_clave := left(v_clave, 30) || '_' || substr(md5(gen_random_uuid()::text), 1, 6);
  end if;
  insert into public.checklist_puntos (plantilla, clave, etiqueta, orden, activo, creado_por)
  values (p_plantilla, v_clave, v_etiqueta, p_orden, p_activo, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Revisión del acta con los puntos activos de la plantilla (reemplaza la versión de
-- 20261204000100_actas_danos: misma validación y mismos daños, puntos desde la tabla).
create or replace function privado.revision_acta(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_puntos text[];
  v_adicionales jsonb;
  v_items jsonb;
  v_detalle text;
  v_objetos text;
  v_llaves text;
  v_resultado jsonb;
begin
  if p is null or p = '{}'::jsonb or jsonb_typeof(p) = 'null' then
    return '{}'::jsonb;
  end if;
  if jsonb_typeof(p) <> 'object' or jsonb_typeof(p->'items') is distinct from 'object' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  select array_agg(c.clave order by c.orden, c.clave),
    coalesce(jsonb_agg(jsonb_build_object('clave', c.clave, 'etiqueta', c.etiqueta)
      order by c.orden, c.clave) filter (where not c.base), '[]'::jsonb)
  into v_puntos, v_adicionales
  from public.checklist_puntos c where c.plantilla = 'revision_acta' and c.activo;
  v_items := p->'items';
  if (select count(*) from jsonb_object_keys(v_items)) <> cardinality(v_puntos)
     or exists (
       select 1 from jsonb_each(v_items) e
       where not (e.key = any (v_puntos)) or jsonb_typeof(e.value) <> 'string'
         or e.value #>> '{}' not in ('bien', 'danado', 'falta')
     ) then
    raise exception 'Revisa todos los puntos del vehículo' using errcode = '22023';
  end if;
  v_detalle := btrim(coalesce(p->>'detalle', ''));
  v_objetos := btrim(coalesce(p->>'objetos', ''));
  v_llaves := btrim(coalesce(p->>'llaves', ''));
  if length(v_detalle) > 1000 or length(v_objetos) > 500 or v_llaves !~ '^([0-9]{1,2})?$' then
    raise exception 'Revisión del vehículo inválida' using errcode = '22023';
  end if;
  if v_detalle = '' and exists (select 1 from jsonb_each_text(v_items) e where e.value <> 'bien') then
    raise exception 'Describe los daños o faltantes marcados' using errcode = '22023';
  end if;
  v_resultado := jsonb_build_object('items', v_items, 'detalle', v_detalle, 'objetos', v_objetos,
    'llaves', nullif(v_llaves, '')::integer);
  if jsonb_array_length(v_adicionales) > 0 then
    v_resultado := v_resultado || jsonb_build_object('adicionales', v_adicionales);
  end if;
  if p ? 'danos' then
    v_resultado := v_resultado || jsonb_build_object('danos', privado.validar_danos_acta(p->'danos'));
  end if;
  return v_resultado;
end $$;
revoke all on function privado.revision_acta(jsonb) from public, anon, authenticated, service_role;

-- ------------------------------------------------------------ Servicios
alter table public.productos
  add column tiempo_estandar_min integer check (tiempo_estandar_min is null or tiempo_estandar_min between 1 and 6000);

create function public.guardar_servicio_catalogo_erp(p_id text, p_precio numeric, p_minutos integer)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_actual public.productos;
  v_nuevo public.productos;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_precio is not null and (p_precio < 0 or p_precio > 99999999.99 or scale(p_precio) > 2) then
    raise exception 'El precio va de 0 a 99 999 999.99 con dos decimales' using errcode = '22023';
  end if;
  if p_minutos is not null and p_minutos not between 1 and 6000 then
    raise exception 'El tiempo estándar va de 1 a 6000 minutos' using errcode = '22023';
  end if;
  select * into v_actual from public.productos where legacy_id = p_id for update;
  if not found or v_actual.tipo <> 'servicio' then
    raise exception 'El servicio no existe' using errcode = '22023';
  end if;
  update public.productos set precio_minorista = p_precio, tiempo_estandar_min = p_minutos,
    actualizado_en = now()
  where legacy_id = p_id returning * into v_nuevo;
  -- productos no tiene columna id: se audita a mano como guardar_producto_erp.
  if to_jsonb(v_actual) - 'actualizado_en' is distinct from to_jsonb(v_nuevo) - 'actualizado_en' then
    insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
    values (auth.uid(), 'productos', md5(p_id)::uuid, 'UPDATE', to_jsonb(v_actual), to_jsonb(v_nuevo));
  end if;
end $$;

create function public.servicios_catalogo_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', p.legacy_id, 'nombre', p.nombre, 'categoria', p.categoria,
      'precio', p.precio_minorista, 'minutos', p.tiempo_estandar_min, 'activo', p.activo)
      order by p.activo desc, p.categoria, p.nombre)
    from public.productos p where p.tipo = 'servicio'
  ), '[]'::jsonb);
end $$;

-- ------------------------------------------------------------ Categorías
create table public.categorias_producto (
  id uuid primary key default gen_random_uuid(),
  nombre text not null check (length(nombre) between 2 and 60),
  activo boolean not null default true,
  creado timestamptz not null default now(),
  creado_por uuid references public.perfiles(id),
  actualizado timestamptz,
  actualizado_por uuid references public.perfiles(id)
);
create unique index categorias_producto_nombre on public.categorias_producto (lower(nombre));
-- Parte de las categorías que ya usan los productos.
insert into public.categorias_producto (nombre)
select distinct on (lower(btrim(p.categoria))) btrim(p.categoria)
from public.productos p where length(btrim(p.categoria)) between 2 and 60
order by lower(btrim(p.categoria)), btrim(p.categoria);

alter table public.categorias_producto enable row level security;
revoke all on public.categorias_producto from public, anon, authenticated, service_role;
grant select on public.categorias_producto to authenticated;
create policy categorias_producto_lectura on public.categorias_producto for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_categorias_producto after insert or update or delete on public.categorias_producto
  for each row execute function privado.registrar_auditoria();

-- Categorías con cuántos productos y servicios las usan (cualquier rol del sistema).
create function public.categorias_producto_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'activo', c.activo,
      'productos', (select count(*) from public.productos p where btrim(p.categoria) = c.nombre))
      order by c.activo desc, lower(c.nombre))
    from public.categorias_producto c
  ), '[]'::jsonb);
end $$;

-- Alta (p_id null), cambio de nombre o desactivación. Al renombrar, los productos que
-- usaban el nombre anterior pasan al nuevo (una fila de auditoría por el cambio masivo).
create function public.guardar_categoria_producto_erp(p_id uuid, p_nombre text, p_activo boolean)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text := regexp_replace(btrim(coalesce(p_nombre, '')), '\s+', ' ', 'g');
  v_actual public.categorias_producto;
  v_id uuid;
  v_productos integer := 0;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_nombre) not between 2 and 60 then
    raise exception 'Escribe el nombre de la categoría (2 a 60 caracteres)' using errcode = '22023';
  end if;
  if p_activo is null then
    raise exception 'Indica si la categoría está activa' using errcode = '22023';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(202612070503);
  if exists (select 1 from public.categorias_producto c
             where lower(c.nombre) = lower(v_nombre) and c.id is distinct from p_id) then
    raise exception 'Ya existe la categoría «%»', v_nombre using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.categorias_producto (nombre, activo, creado_por)
    values (v_nombre, p_activo, auth.uid()) returning id into v_id;
    return jsonb_build_object('id', v_id, 'productos', 0);
  end if;
  select * into v_actual from public.categorias_producto where id = p_id for update;
  if not found then
    raise exception 'La categoría no existe' using errcode = '22023';
  end if;
  update public.categorias_producto set nombre = v_nombre, activo = p_activo,
    actualizado = now(), actualizado_por = auth.uid()
  where id = p_id;
  if v_actual.nombre <> v_nombre then
    update public.productos set categoria = v_nombre, actualizado_en = now()
    where btrim(categoria) = v_actual.nombre;
    get diagnostics v_productos = row_count;
    if v_productos > 0 then
      insert into public.auditoria(actor_id, tabla, registro_id, operacion, antes, despues)
      values (auth.uid(), 'productos', p_id, 'UPDATE',
        jsonb_build_object('categoria', v_actual.nombre),
        jsonb_build_object('categoria', v_nombre, 'productos', v_productos));
    end if;
  end if;
  return jsonb_build_object('id', p_id, 'productos', v_productos);
end $$;

revoke all on function public.guardar_punto_checklist_erp(uuid, text, text, integer, boolean) from public, anon, service_role;
revoke all on function public.guardar_servicio_catalogo_erp(text, numeric, integer) from public, anon, service_role;
revoke all on function public.servicios_catalogo_erp() from public, anon, service_role;
revoke all on function public.categorias_producto_erp() from public, anon, service_role;
revoke all on function public.guardar_categoria_producto_erp(uuid, text, boolean) from public, anon, service_role;
grant execute on function public.guardar_punto_checklist_erp(uuid, text, text, integer, boolean) to authenticated;
grant execute on function public.guardar_servicio_catalogo_erp(text, numeric, integer) to authenticated;
grant execute on function public.servicios_catalogo_erp() to authenticated;
grant execute on function public.categorias_producto_erp() to authenticated;
grant execute on function public.guardar_categoria_producto_erp(uuid, text, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207050300_ventas_demo_ruc.sql
-- ---------------------------------------------------------------------

-- PT-13.1 · Filtro Demo/RUC en los listados de ventas.
--
-- Mismo criterio que dashboard_erp / dashboard_anio: una venta es «RUC» (fiscal) cuando
-- tiene comprobante aceptado por SUNAT en ambiente de producción y no tiene una nota de
-- crédito aceptada en producción. «Demo» = todas las ventas.
--
-- Los comprobantes solo los leen admin y caja (RLS de cpe_ventas_erp), pero el vendedor
-- también lista ventas: por eso la vista usa los derechos de su dueño (como
-- empresa_publica) y repite en su WHERE la regla de lectura de ventas_taller
-- (admin, vendedor y caja). Solo expone si la venta es fiscal, no los datos del comprobante.

create view public.ventas_demo_ruc_erp with (security_barrier = true) as
select v.id, v.numero, v.cliente, v.documento, v.placa, v.visita_id, v.registrada,
  v.subtotal, v.igv, v.total,
  case when v.anulada is null then v.total - c.cobrado else 0 end as saldo,
  v.anulada,
  exists (
    select 1 from public.cpe_ventas_erp e
    where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado'
  ) and not exists (
    select 1 from public.notas_credito_erp n
    where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
  ) as fiscal
from public.ventas_taller v
cross join lateral (
  select coalesce(sum(k.importe), 0) as cobrado
  from public.ventas_taller_cobros k where k.venta_id = v.id
) c
where (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja');

revoke all on public.ventas_demo_ruc_erp from public, anon, authenticated, service_role;
grant select on public.ventas_demo_ruc_erp to authenticated;

-- ---------------------------------------------------------------------
-- 20261207050400_exportaciones_erp.sql
-- ---------------------------------------------------------------------

-- PT-13.2 · Exportar a Excel existencias y kardex completos.
--
-- consultar_existencias_sistema y kardex_stock_erp devuelven páginas de 25 filas para la
-- pantalla; para el Excel se necesita todo lo filtrado de una vez. Estas funciones aplican
-- los mismos filtros y permisos (admin, vendedor y caja) y devuelven hasta 20 001 filas
-- (la ruta avisa si se llegó al límite de 20 000).

create function public.exportar_existencias_erp(p_termino text)
returns table(codigo text, nombre text, categoria text, marca text, unidad text, existencia numeric)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(p_termino), 0) > 80 then
    raise exception 'La búsqueda tiene hasta 80 caracteres' using errcode = '22023';
  end if;
  return query
  select p.legacy_id, p.nombre, p.categoria, p.marca, p.unidad,
    coalesce((select sum(e.fisico) from public.existencias e where e.producto_legacy_id = p.legacy_id), 0)
      + coalesce((select sum(s.ajuste_neto) from public.stock_operativo_saldos s where s.producto_id = p.legacy_id), 0)
  from public.productos p
  where p.tipo = 'almacenable' and length(trim(p.nombre)) > 0
    and (coalesce(trim(p_termino), '') = ''
      or strpos(lower(p.nombre), lower(trim(p_termino))) > 0
      or strpos(lower(p.marca), lower(trim(p_termino))) > 0)
  order by p.nombre, p.legacy_id
  limit 20001;
end $$;

create function public.exportar_kardex_erp(p_termino text, p_almacen text)
returns table(producto text, unidad text, almacen text, variacion numeric, tipo text, referencia uuid,
  registrado timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(p_termino), 0) > 80 then
    raise exception 'La búsqueda tiene hasta 80 caracteres' using errcode = '22023';
  end if;
  return query
  select p.nombre, p.unidad, m.almacen, m.variacion, m.tipo, m.referencia, m.registrado
  from public.movimientos_stock_erp m join public.productos p on p.legacy_id = m.producto_id
  where (coalesce(p_almacen, '') = '' or m.almacen = p_almacen)
    and (coalesce(btrim(p_termino), '') = ''
      or strpos(lower(p.nombre), lower(btrim(p_termino))) > 0
      or strpos(lower(p.legacy_id), lower(btrim(p_termino))) > 0
      or m.referencia::text = btrim(p_termino))
  order by m.registrado desc, m.id desc
  limit 20001;
end $$;

revoke all on function public.exportar_existencias_erp(text) from public, anon, service_role;
revoke all on function public.exportar_kardex_erp(text, text) from public, anon, service_role;
grant execute on function public.exportar_existencias_erp(text) to authenticated;
grant execute on function public.exportar_kardex_erp(text, text) to authenticated;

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
      ('20261207050000','configuracion_empresa'),
      ('20261207050100','parametros_erp'),
      ('20261207050200','catalogos_editables'),
      ('20261207050300','ventas_demo_ruc'),
      ('20261207050400','exportaciones_erp');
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

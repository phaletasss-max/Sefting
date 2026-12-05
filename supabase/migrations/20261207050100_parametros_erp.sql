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

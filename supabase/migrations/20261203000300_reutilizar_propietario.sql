create function privado.normalizar_documento_cliente(valor text) returns text
language sql immutable strict set search_path = '' as $$
  with entrada as (
    select regexp_replace(upper(valor), '^[[:space:]]+|[[:space:]]+$', '', 'g') as texto
  ), partes as (
    select case
        when texto ~ '^D\.?N\.?I\.?' then 8
        when texto ~ '^R\.?U\.?C\.?' then 11
      end as longitud,
      regexp_replace(texto, '^(D\.?N\.?I\.?|R\.?U\.?C\.?)[[:space:]:#-]*', '') as numero
    from entrada
  ), digitos as (
    select longitud, regexp_replace(numero, '[[:space:].-]', '', 'g') as numero
    from partes where numero ~ '^[0-9][-0-9[:space:].]*$'
  )
  select numero from digitos
  where length(numero) in (8, 11) and (longitud is null or length(numero) = longitud);
$$;

revoke all on function privado.normalizar_documento_cliente(text) from public, anon;

alter table public.clientes add column documento_normalizado text
  generated always as (privado.normalizar_documento_cliente(documento)) stored;
create index clientes_documento_normalizado_idx on public.clientes(documento_normalizado)
  where documento_normalizado is not null;

create or replace function public.registrar_vehiculo(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  propietario uuid;
  vehiculo uuid;
  documento text := nullif(trim(p->>'documento'), '');
  documento_clave text := privado.normalizar_documento_cliente(documento);
  coincidencias uuid[];
  hay_inactivos boolean;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Operación no autorizada';
  end if;

  propietario := nullif(p->>'cliente_id', '')::uuid;
  if propietario is not null then
    if not exists (select 1 from public.clientes where id = propietario and activo) then
      raise exception 'Propietario inválido';
    end if;
  elsif documento_clave is not null then
    -- Serialize registrations for this document and retain legacy rows and their links.
    perform pg_advisory_xact_lock(hashtextextended('cliente-documento:' || documento_clave, 0));
    select array_agg(c.id) filter (where c.activo), coalesce(bool_or(not c.activo), false)
    into coincidencias, hay_inactivos
    from public.clientes c where c.documento_normalizado = documento_clave;

    case
      when cardinality(coincidencias) > 1 then
        raise exception using errcode = 'SF001', message = 'El documento corresponde a más de un propietario activo';
      when cardinality(coincidencias) = 1 then
        propietario := coincidencias[1];
      when hay_inactivos then
        raise exception using errcode = 'SF002', message = 'El documento corresponde a un propietario inactivo';
      else
        documento := documento_clave;
    end case;
  end if;

  if propietario is null then
    if coalesce(length(trim(p->>'nombre')), 0) not between 2 and 120 then
      raise exception using errcode = 'SF003', message = 'Nombre del nuevo propietario inválido';
    end if;
    insert into public.clientes(nombre, documento, telefono)
    values(trim(p->>'nombre'), documento, nullif(trim(p->>'telefono'), ''))
    returning id into propietario;
  end if;

  if coalesce(length(trim(p->>'marca')), 0) not between 1 and 80
     or coalesce(length(trim(p->>'modelo')), 0) not between 1 and 80 then
    raise exception 'Vehículo inválido';
  end if;
  insert into public.vehiculos(cliente_id, placa, marca, modelo, kilometraje, anio, color, vin)
  values(propietario, upper(regexp_replace(p->>'placa', '[- ]', '', 'g')), trim(p->>'marca'), trim(p->>'modelo'),
    (p->>'kilometraje')::int, nullif(p->>'anio', '')::int, nullif(p->>'color', ''), nullif(p->>'vin', ''))
  returning id into vehiculo;
  return vehiculo;
end $$;

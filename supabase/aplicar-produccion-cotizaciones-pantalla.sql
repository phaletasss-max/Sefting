-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261206000300_cotizaciones_pantalla.sql … 20261206000300_cotizaciones_pantalla.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.guardar_borrador(uuid,uuid,integer,integer,text,text,jsonb)') is not null) then
    raise exception 'Falta una migración anterior (20261206000200_cotizaciones_estados). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.previsualizar_cotizacion_erp(jsonb)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261206000300_cotizaciones_pantalla.sql
-- ---------------------------------------------------------------------

-- PT-03.3: cálculo de importes en el editor y seguimiento de cotizaciones.
create function privado.importes_linea_cotizacion(
  p_cantidad numeric, p_precio numeric, p_descuento numeric, p_afectacion text,
  out subtotal numeric, out igv numeric, out total numeric, out error text
) language plpgsql immutable set search_path = '' as $$
declare
  v_bruto numeric := round(p_cantidad * p_precio, 2);
  v_total numeric := v_bruto - p_descuento;
begin
  if p_descuento > v_bruto then
    error := 'El descuento no puede superar el importe de la línea';
  elsif v_total not between 0 and 9999999999.99 then
    error := 'El total de la línea está fuera de rango';
  else
    total := v_total;
    subtotal := case when p_afectacion = 'gravado' then round(total / 1.18, 2) else total end;
    igv := total - subtotal;
  end if;
end $$;

create or replace function privado.calcular_linea_cotizacion() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_importes record;
begin
  select * into v_importes
  from privado.importes_linea_cotizacion(new.cantidad, new.precio_unitario, new.descuento, new.afectacion);
  if v_importes.error is not null then
    raise exception '%', v_importes.error using errcode = '22023';
  end if;
  new.subtotal := v_importes.subtotal;
  new.igv := v_importes.igv;
  new.total := v_importes.total;
  return new;
end $$;

create function public.previsualizar_cotizacion_erp(p_lineas jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_linea jsonb;
  v_resultado jsonb;
  v_lineas jsonb := '[]'::jsonb;
  v_totales jsonb;
  v_error text;
  v_importes record;
  v_validas integer := 0;
  v_subtotal numeric := 0;
  v_igv numeric := 0;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Revisa las líneas de la cotización' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 100 then
    raise exception 'Registra entre 1 y 100 líneas de cotización' using errcode = '22023';
  end if;

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    if v_linea = 'null'::jsonb then
      v_resultado := null;
    elsif jsonb_typeof(v_linea) <> 'object'
      or coalesce(v_linea->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_linea->>'descuento', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_linea->>'afectacion', '') not in ('gravado', 'exonerado') then
      v_resultado := jsonb_build_object('error', 'Revisa la cantidad, el precio, el descuento y la afectación.');
    elsif (v_linea->>'cantidad')::numeric <= 0 then
      v_resultado := jsonb_build_object('error', 'La cantidad debe ser mayor que cero.');
    else
      select * into v_importes from privado.importes_linea_cotizacion(
        (v_linea->>'cantidad')::numeric, (v_linea->>'precio')::numeric,
        (v_linea->>'descuento')::numeric, v_linea->>'afectacion'
      );
      if v_importes.error is not null then
        v_resultado := jsonb_build_object('error', v_importes.error);
      else
        v_resultado := jsonb_build_object('subtotal', v_importes.subtotal, 'igv', v_importes.igv, 'total', v_importes.total);
        v_validas := v_validas + 1;
        v_subtotal := v_subtotal + v_importes.subtotal;
        v_igv := v_igv + v_importes.igv;
      end if;
    end if;
    v_lineas := v_lineas || jsonb_build_array(v_resultado);
  end loop;

  if v_validas = jsonb_array_length(p_lineas) then
    if v_subtotal + v_igv <= 9999999999.99 then
      v_totales := jsonb_build_object('subtotal', v_subtotal, 'igv', v_igv, 'total', v_subtotal + v_igv);
    else
      v_error := 'El total de la cotización está fuera de rango';
    end if;
  end if;
  return jsonb_build_object('lineas', v_lineas, 'totales', v_totales, 'error', v_error);
end $$;

create or replace view public.resumen_cotizaciones_erp with (security_invoker = true) as
select q.id, q.codigo, q.version, q.origen, q.visita_id, q.creada, q.vence, q.estado,
  q.condiciones, q.garantia, q.subtotal, q.igv, q.total, q.presupuesto_global, q.motivo_rechazo,
  coalesce(c.nombre, q.cliente_libre) as cliente, v.placa, detalle.descripcion, detalle.lineas,
  q.revision, q.reemplazada_por, q.enviada_en, q.aprobada_en, q.aprobada_nombre, q.aprobada_medio,
  q.rechazada as rechazada_en, q.vendedor_id,
  (q.estado = 'enviada' and not q.presupuesto_global and q.reemplazada_por is null
    and q.vence between (now() at time zone 'America/Lima')::date and (now() at time zone 'America/Lima')::date + 3)
    as por_vencer
from public.cotizaciones_erp q
left join public.clientes c on c.id = q.cliente_id
left join public.vehiculos v on v.id = q.vehiculo_id
cross join lateral (
  select string_agg(l.descripcion, E'\n' order by l.orden) as descripcion,
    coalesce(jsonb_agg(to_jsonb(l) - 'retirada_en' order by l.orden), '[]'::jsonb) as lineas
  from public.cotizacion_lineas_erp l where l.cotizacion_id = q.id and l.retirada_en is null
) detalle;

create index cotizaciones_erp_vendedor_idx on public.cotizaciones_erp (vendedor_id, creada desc, id)
  where vendedor_id is not null;

create function public.vendedores_cotizaciones_erp() returns table (id uuid, nombre text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return query
    select p.id, p.nombre from public.perfiles p
    where exists (select 1 from public.cotizaciones_erp q where q.vendedor_id = p.id)
    order by p.nombre, p.id;
end $$;

revoke all on function privado.importes_linea_cotizacion(numeric, numeric, numeric, text)
  from public, anon, authenticated, service_role;
revoke all on function public.previsualizar_cotizacion_erp(jsonb), public.vendedores_cotizaciones_erp()
  from public, anon, authenticated, service_role;
grant execute on function public.previsualizar_cotizacion_erp(jsonb), public.vendedores_cotizaciones_erp()
  to authenticated;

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
      ('20261206000300','cotizaciones_pantalla');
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

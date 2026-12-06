-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207060000_convertir_cotizacion.sql … 20261207060000_convertir_cotizacion.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('privado.validar_ot_no_cancelada(uuid)') is not null) then
    raise exception 'Falta una migración anterior (20261207050500_cancelacion_ot_cotizaciones). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.convertir_cotizacion(uuid)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207060000_convertir_cotizacion.sql
-- ---------------------------------------------------------------------

-- PT-03.5: conversión de una cotización aprobada (taller o mostrador) a venta.
alter table public.cotizaciones_erp
  add column venta_id uuid references public.ventas_taller(id),
  add constraint cotizaciones_erp_venta_convertida check (
    (estado = 'convertida') = (venta_id is not null)
  );

alter table public.ventas_taller
  drop constraint ventas_taller_origen,
  add constraint ventas_taller_origen check (
    (visita_id is not null and cotizacion_id is not null and placa is not null
      and solicitud_mostrador is null and cliente_mostrador_id is null)
    or (visita_id is null and cotizacion_id is null and placa is null and solicitud_mostrador is not null)
    or (visita_id is null and cotizacion_id is not null and placa is null and solicitud_mostrador is null)
  );

create or replace view public.resumen_cotizaciones_erp with (security_invoker = true) as
select q.id, q.codigo, q.version, q.origen, q.visita_id, q.creada, q.vence, q.estado,
  q.condiciones, q.garantia, q.subtotal, q.igv, q.total, q.presupuesto_global, q.motivo_rechazo,
  coalesce(c.nombre, q.cliente_libre) as cliente, v.placa, detalle.descripcion, detalle.lineas,
  q.revision, q.reemplazada_por, q.enviada_en, q.aprobada_en, q.aprobada_nombre, q.aprobada_medio,
  q.rechazada as rechazada_en, q.vendedor_id,
  (q.estado = 'enviada' and not q.presupuesto_global and q.reemplazada_por is null
    and q.vence between (now() at time zone 'America/Lima')::date and (now() at time zone 'America/Lima')::date + 3)
    as por_vencer,
  q.venta_id
from public.cotizaciones_erp q
left join public.clientes c on c.id = q.cliente_id
left join public.vehiculos v on v.id = q.vehiculo_id
cross join lateral (
  select string_agg(l.descripcion, E'\n' order by l.orden) as descripcion,
    coalesce(jsonb_agg(to_jsonb(l) - 'retirada_en' order by l.orden), '[]'::jsonb) as lineas
  from public.cotizacion_lineas_erp l where l.cotizacion_id = q.id and l.retirada_en is null
) detalle;

create function public.convertir_cotizacion(p_id uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_cotizacion public.cotizaciones_erp;
  v_cliente text;
  v_documento text;
  v_placa text;
  v_venta uuid;
  v_linea public.cotizacion_lineas_erp;
  v_posicion integer := 0;
  v_precio numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'Selecciona una cotización válida' using errcode = '22023';
  end if;

  v_visita := privado.bloquear_visita_cotizacion(p_id);
  v_cotizacion := privado.bloquear_cotizacion_comercial(p_id);

  if v_cotizacion.estado = 'convertida' and v_cotizacion.venta_id is not null then
    return v_cotizacion.venta_id;
  end if;
  if v_cotizacion.estado <> 'aprobada' then
    raise exception 'Solo puedes convertir una cotización aprobada' using errcode = '22023';
  end if;
  if v_cotizacion.subtotal <= 0 then
    raise exception 'La cotización debe tener un importe positivo para convertirse en venta' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where cotizacion_id = p_id and anulada is null) then
    raise exception 'La cotización ya tiene una venta vigente' using errcode = '22023';
  end if;

  if v_cotizacion.origen = 'taller' then
    if v_visita.id is null then
      raise exception 'No se encontró la visita vinculada a la cotización' using errcode = '22023';
    end if;
    if v_visita.cotizacion_aprobada_id is distinct from v_cotizacion.id then
      raise exception 'Esta cotización no es la aprobación vigente de la visita' using errcode = '22023';
    end if;
    if exists (select 1 from public.ventas_taller where visita_id = v_visita.id and anulada is null) then
      raise exception 'La visita ya tiene una venta vigente' using errcode = '22023';
    end if;
    select c.nombre, c.documento, vh.placa into v_cliente, v_documento, v_placa
    from public.vehiculos vh
    join public.clientes c on c.id = v_visita.cliente_id
    where vh.id = v_visita.vehiculo_id;
    if not found then
      raise exception 'No se encontraron los datos del cliente y vehículo de la visita' using errcode = '22023';
    end if;
    insert into public.ventas_taller (
      cotizacion_id, visita_id, cliente, documento, placa, subtotal, igv, registrada_por
    ) values (
      v_cotizacion.id, v_visita.id, v_cliente, v_documento, v_placa,
      v_cotizacion.subtotal, v_cotizacion.igv, auth.uid()
    ) returning id into strict v_venta;
  else
    if v_cotizacion.cliente_id is not null then
      select c.nombre, c.documento into v_cliente, v_documento
      from public.clientes c where c.id = v_cotizacion.cliente_id;
      if not found then
        raise exception 'No se encontró el cliente de la cotización' using errcode = '22023';
      end if;
    else
      v_cliente := v_cotizacion.cliente_libre;
      v_documento := null;
    end if;
    insert into public.ventas_taller (
      cotizacion_id, cliente, documento, subtotal, igv, registrada_por, cliente_mostrador_id
    ) values (
      v_cotizacion.id, v_cliente, v_documento,
      v_cotizacion.subtotal, v_cotizacion.igv, auth.uid(), v_cotizacion.cliente_id
    ) returning id into strict v_venta;
  end if;

  for v_linea in
    select * from public.cotizacion_lineas_erp
    where cotizacion_id = p_id and retirada_en is null
    order by orden
  loop
    if length(btrim(v_linea.descripcion)) < 2 then
      raise exception 'La descripción de la línea % debe tener al menos 2 caracteres para vender', v_linea.orden
        using errcode = '22023';
    end if;
    v_posicion := v_posicion + 1;
    v_precio := round(v_linea.subtotal / v_linea.cantidad, 2);
    insert into public.ventas_taller_items (
      venta_id, orden, tipo, descripcion, cantidad, precio_unitario
    ) values (
      v_venta,
      v_posicion,
      case when v_linea.tipo = 'almacenable' then 'repuesto' else 'servicio' end,
      btrim(v_linea.descripcion),
      v_linea.cantidad,
      v_precio
    );
  end loop;

  if v_posicion = 0 then
    raise exception 'La cotización no tiene líneas activas para convertir' using errcode = '22023';
  end if;

  update public.cotizaciones_erp
  set estado = 'convertida', venta_id = v_venta, revision = revision + 1
  where id = p_id;

  return v_venta;
end $$;

-- Si una venta generada desde una cotización con líneas se anula sin cobros,
-- la cotización regresa a aprobada para poder volver a convertirse.
create or replace function public.anular_venta_mostrador(p_venta uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_linea record;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(length(btrim(p_motivo)), 0) not between 3 and 240 then
    raise exception 'Motivo de anulación inválido' using errcode = '22023';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  if v_venta.anulada is not null then return; end if;
  if exists(select 1 from public.ventas_taller_cobros where venta_id = p_venta) then
    raise exception 'La venta tiene cobros registrados' using errcode = '22023';
  end if;
  for v_linea in select producto_id, almacen, sum(cantidad) as cantidad
    from public.ventas_taller_items where venta_id = p_venta and producto_id is not null
    group by producto_id, almacen order by producto_id collate "C", almacen collate "C" loop
    perform privado.mover_stock_erp(v_linea.producto_id, v_linea.almacen, v_linea.cantidad, 'devolucion', p_venta);
  end loop;
  update public.ventas_taller set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = btrim(p_motivo)
  where id = p_venta;
  if v_venta.cotizacion_id is not null then
    update public.cotizaciones_erp
    set estado = 'aprobada', venta_id = null, revision = revision + 1
    where id = v_venta.cotizacion_id and venta_id = p_venta and estado = 'convertida';
  end if;
end $$;

revoke all on function public.convertir_cotizacion(uuid), public.anular_venta_mostrador(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.convertir_cotizacion(uuid), public.anular_venta_mostrador(uuid, text)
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
      ('20261207060000','convertir_cotizacion');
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

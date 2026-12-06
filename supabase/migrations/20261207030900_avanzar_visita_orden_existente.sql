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

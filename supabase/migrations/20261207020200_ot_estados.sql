-- PT-21.2 · Estados completos de la orden de trabajo.
--   Pendiente → En diagnóstico → Esperando aprobación → En reparación ⇄ Esperando repuestos
--   → Control de calidad → Terminado → Entregado; Cancelado desde cualquier estado abierto.
--   · La visita conserva sus seis estados (cotización, venta, actas y entrega siguen igual).
--     Cada cambio de la visita mueve la orden con un trigger: ingresado → Pendiente,
--     cotizado → Esperando aprobación, aprobado/en_proceso → En reparación, listo → Terminado,
--     entregado → Entregado (o Cancelado si salió sin trabajo).
--   · Los estados propios de la orden (diagnóstico, repuestos, control de calidad) se cambian
--     con cambiar_estado_ot, que valida la transición y el rol; Terminado pasa por avanzar_visita.
--   · cancelar_ot exige motivo y deja la orden cancelada; el vehículo sale con
--     retirar_vehiculo_cancelado (acta de salida, sin cobro). Cuando existan reservas de
--     repuestos (PT-04) la cancelación deberá liberarlas.

alter table public.ordenes_trabajo
  add column estado text,
  add column estado_desde timestamptz,
  add column cancelada timestamptz,
  add column cancelada_por uuid references public.perfiles(id),
  add column motivo_cancelacion text;

-- Estado de las órdenes existentes según su visita. Un retiro sin trabajo queda Cancelado.
update public.ordenes_trabajo o set
  estado = case v.estado
    when 'ingresado' then 'pendiente'
    when 'cotizado' then 'esperando_aprobacion'
    when 'aprobado' then 'en_reparacion'
    when 'en_proceso' then 'en_reparacion'
    when 'listo' then 'terminado'
    else case when a.observaciones like 'Retiro sin trabajo:%' then 'cancelado' else 'entregado' end
  end,
  estado_desde = case v.estado
    when 'ingresado' then v.ingreso
    when 'listo' then coalesce(o.finalizada, o.creada, v.ingreso)
    when 'entregado' then coalesce(v.salida, a.registrada, v.ingreso)
    else greatest(v.ingreso, o.creada)
  end,
  cancelada = case when v.estado = 'entregado' and a.observaciones like 'Retiro sin trabajo:%'
    then coalesce(v.salida, a.registrada) end,
  motivo_cancelacion = case when v.estado = 'entregado' and a.observaciones like 'Retiro sin trabajo:%'
    then left(btrim(substr(a.observaciones, 20)), 240) end
from public.visitas v
left join public.actas a on a.visita_id = v.id and a.tipo = 'salida'
where v.id = o.visita_id;

update public.ordenes_trabajo set motivo_cancelacion = 'Retiro sin trabajo'
where estado = 'cancelado' and length(coalesce(motivo_cancelacion, '')) < 3;

alter table public.ordenes_trabajo
  alter column estado set default 'pendiente',
  alter column estado set not null,
  alter column estado_desde set default now(),
  alter column estado_desde set not null,
  add constraint ordenes_trabajo_estado check (estado in ('pendiente', 'en_diagnostico',
    'esperando_aprobacion', 'esperando_repuestos', 'en_reparacion', 'control_calidad',
    'terminado', 'entregado', 'cancelado')),
  add constraint ordenes_trabajo_cancelacion check (
    (estado = 'cancelado') = (cancelada is not null)
    and (cancelada is null or length(motivo_cancelacion) between 3 and 240)
  );
create index ordenes_trabajo_estado_idx on public.ordenes_trabajo (estado, estado_desde);

-- ---------------------------------------------------------------- Quién trabaja la orden
-- El mecánico responsable (PT-21.3 suma a los demás mecánicos asignados).
create function privado.mecanico_de_ot(p_orden uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ordenes_trabajo o where o.id = p_orden and o.operador_id = auth.uid())
$$;
revoke all on function privado.mecanico_de_ot(uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- Sincronía con la visita
create function privado.ot_sincronizar_estado() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden public.ordenes_trabajo;
  v_nuevo text;
  v_motivo text;
begin
  if new.estado is not distinct from old.estado then
    return null;
  end if;
  select * into v_orden from public.ordenes_trabajo where visita_id = new.id for update;
  if not found then
    return null;
  end if;
  if v_orden.estado = 'cancelado' then
    if new.estado = 'entregado' then
      return null;
    end if;
    raise exception 'La orden de trabajo % está cancelada', v_orden.codigo using errcode = '22023';
  end if;
  v_nuevo := case new.estado
    when 'ingresado' then 'pendiente'
    when 'cotizado' then 'esperando_aprobacion'
    when 'aprobado' then case when v_orden.estado = 'esperando_repuestos' then v_orden.estado else 'en_reparacion' end
    when 'en_proceso' then case when v_orden.estado in ('en_reparacion', 'esperando_repuestos', 'control_calidad')
      then v_orden.estado else 'en_reparacion' end
    when 'listo' then 'terminado'
    when 'entregado' then case when old.estado = 'listo' then 'entregado' else 'cancelado' end
  end;
  if v_nuevo = 'cancelado' then
    -- Retiro sin trabajo: el motivo es el del acta de salida.
    select left(btrim(regexp_replace(a.observaciones, '^Retiro sin trabajo:\s*', '')), 240) into v_motivo
    from public.actas a where a.visita_id = new.id and a.tipo = 'salida';
    update public.ordenes_trabajo set estado = 'cancelado', estado_desde = now(), cancelada = now(),
      cancelada_por = auth.uid(),
      motivo_cancelacion = case when length(coalesce(v_motivo, '')) >= 3 then v_motivo else 'Retiro sin trabajo' end
    where id = v_orden.id;
  elsif v_nuevo is distinct from v_orden.estado then
    update public.ordenes_trabajo set estado = v_nuevo, estado_desde = now() where id = v_orden.id;
  end if;
  return null;
end $$;
revoke all on function privado.ot_sincronizar_estado() from public, anon, authenticated, service_role;
create trigger visitas_estado_orden after update of estado on public.visitas
  for each row execute function privado.ot_sincronizar_estado();

-- ---------------------------------------------------------------- Transiciones propias de la orden
-- p_nota queda en la línea de tiempo de la orden (PT-21.4).
create function public.cambiar_estado_ot(p_orden uuid, p_estado text, p_nota text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_asignado boolean;
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_nota) > 500 then
    raise exception 'La nota admite hasta 500 caracteres' using errcode = '22023';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  v_asignado := privado.mecanico_de_ot(p_orden);
  if v_rol = 'mecanico' and not v_asignado then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_visita from public.visitas where id = v_orden.visita_id for update;
  if v_visita.salida is not null or v_orden.estado in ('terminado', 'entregado', 'cancelado') then
    raise exception 'La orden % ya no admite cambios de estado', v_orden.codigo using errcode = '22023';
  end if;
  perform set_config('sefting.ot_nota', coalesce(v_nota, ''), true);

  if p_estado = 'en_diagnostico' and v_orden.estado = 'pendiente' then
    null;
  elsif p_estado = 'esperando_repuestos' and v_orden.estado = 'en_reparacion' then
    if v_nota is null then
      raise exception 'Indica qué repuestos se esperan' using errcode = '22023';
    end if;
  elsif p_estado = 'en_reparacion' and v_orden.estado = 'esperando_repuestos' then
    null;
  elsif p_estado = 'control_calidad' and v_orden.estado = 'en_reparacion' then
    if v_visita.estado <> 'en_proceso' then
      raise exception 'Asigna el mecánico y genera la orden antes del control de calidad' using errcode = '22023';
    end if;
  elsif p_estado = 'en_reparacion' and v_orden.estado = 'control_calidad' then
    if v_rol = 'mecanico' then
      raise exception 'Solo quien controla la calidad devuelve la orden a reparación' using errcode = '42501';
    end if;
    if v_nota is null then
      raise exception 'Indica qué se debe corregir' using errcode = '22023';
    end if;
  elsif p_estado = 'terminado' and v_orden.estado = 'control_calidad' then
    if v_rol = 'mecanico' then
      raise exception 'Solo quien controla la calidad da por terminada la orden' using errcode = '42501';
    end if;
    perform public.avanzar_visita(jsonb_build_object('id', v_visita.id, 'estado', 'listo'));
    return;
  elsif p_estado = 'esperando_aprobacion' then
    raise exception 'Registra la cotización para pasar a Esperando aprobación' using errcode = '22023';
  elsif p_estado = 'entregado' then
    raise exception 'Registra la entrega con el acta de salida' using errcode = '22023';
  elsif p_estado = 'cancelado' then
    raise exception 'Usa la cancelación de la orden, con su motivo' using errcode = '22023';
  else
    raise exception 'No se puede pasar de % a %', v_orden.estado, coalesce(p_estado, 'un estado vacío')
      using errcode = '22023';
  end if;
  update public.ordenes_trabajo set estado = p_estado, estado_desde = now() where id = p_orden;
end $$;

-- ---------------------------------------------------------------- Cancelación
-- Antes de empezar el trabajo cancelan administración y ventas; con el trabajo en curso,
-- solo administración. Una venta vigente se anula primero.
create function public.cancelar_ot(p_orden uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la cancelación (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = v_orden.visita_id for update;
  if v_visita.salida is not null or v_orden.estado in ('terminado', 'entregado', 'cancelado') then
    raise exception 'La orden % ya no se puede cancelar', v_orden.codigo using errcode = '22023';
  end if;
  if v_rol <> 'admin' and v_orden.estado not in ('pendiente', 'en_diagnostico', 'esperando_aprobacion') then
    raise exception 'Con el trabajo aprobado o en curso, solo administración cancela la orden' using errcode = '42501';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = v_visita.id and anulada is null) then
    raise exception 'La orden tiene una venta vigente. Anula la venta antes de cancelar' using errcode = '22023';
  end if;
  -- Lo cotizado deja de estar vigente: el vehículo sale sin cobro.
  update public.cotizaciones_erp set estado = 'rechazada', rechazada = now(), motivo_rechazo = 'Orden cancelada: ' || v_motivo
  where visita_id = v_visita.id and estado in ('borrador', 'enviada', 'aprobada');
  perform set_config('sefting.ot_nota', v_motivo, true);
  update public.ordenes_trabajo set estado = 'cancelado', estado_desde = now(), cancelada = now(),
    cancelada_por = auth.uid(), motivo_cancelacion = v_motivo
  where id = p_orden;
end $$;

-- Salida del vehículo de una orden cancelada: acta de salida con el motivo, sin cobro.
create function public.retirar_vehiculo_cancelado(p_visita uuid, p_kilometraje integer, p_salida jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_orden public.ordenes_trabajo;
  v_acta jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_acta := privado.datos_acta(coalesce(p_salida, '{}'::jsonb), 'salida');
  select * into v_visita from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  select * into v_orden from public.ordenes_trabajo where visita_id = p_visita;
  if v_orden.estado is distinct from 'cancelado' or v_visita.salida is not null then
    raise exception 'Solo sale por aquí el vehículo de una orden cancelada que sigue en el taller' using errcode = '22023';
  end if;
  if p_kilometraje is null or p_kilometraje < v_visita.kilometraje then
    raise exception 'Kilometraje inválido' using errcode = '22023';
  end if;
  insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, combustible, observaciones,
    revision, firmante_nombre, firmante_documento, firmante_calidad, conforme, observacion_cliente, registrada_por)
  values (v_visita.id, v_visita.vehiculo_id, v_visita.cliente_id, 'salida', p_kilometraje, v_acta->>'combustible',
    'Retiro sin trabajo: orden ' || v_orden.codigo || ' cancelada. ' || v_orden.motivo_cancelacion,
    v_acta->'revision', v_acta->>'firmante_nombre', v_acta->>'firmante_documento', v_acta->>'firmante_calidad',
    (v_acta->>'conforme')::boolean, v_acta->>'observacion_cliente', auth.uid());
  update public.vehiculos set kilometraje = p_kilometraje where id = v_visita.vehiculo_id;
  update public.visitas set estado = 'entregado', salida = now() where id = p_visita;
end $$;

-- ---------------------------------------------------------------- Tablero
-- Visitas abiertas (las 120 más antiguas) y las últimas 20 entregadas, con su orden.
create function public.tablero_taller_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total_abiertas', (select count(*) from public.visitas where salida is null),
    'total_entregadas', (select count(*) from public.visitas where salida is not null),
    'abiertas', coalesce((
      select jsonb_agg(f order by f.ingreso, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        where v.salida is null
        order by v.ingreso, v.id limit 120
      ) f
    ), '[]'::jsonb),
    'entregadas', coalesce((
      select jsonb_agg(f order by f.salida desc, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        where v.salida is not null
        order by v.salida desc, v.id limit 20
      ) f
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.cambiar_estado_ot(uuid, text, text), public.cancelar_ot(uuid, text),
  public.retirar_vehiculo_cancelado(uuid, integer, jsonb), public.tablero_taller_erp()
  from public, anon, service_role;
grant execute on function public.cambiar_estado_ot(uuid, text, text), public.cancelar_ot(uuid, text),
  public.retirar_vehiculo_cancelado(uuid, integer, jsonb), public.tablero_taller_erp()
  to authenticated;

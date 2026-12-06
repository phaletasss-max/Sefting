-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (11 archivos)
-- 20261207020100_ot_numero_ingreso.sql … 20261207021000_ot_productividad.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.aprobar_conteo_erp(uuid)') is not null) then
    raise exception 'Falta una migración anterior (20261207011400_aprobar_conteo). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.ingresar_visita_ot(jsonb)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207020100_ot_numero_ingreso.sql
-- ---------------------------------------------------------------------

-- PT-21.1 · La orden de trabajo nace con el ingreso y tiene número correlativo OT-000001.
--   · Cada visita nueva crea su orden de trabajo en el mismo momento (trigger), con su número
--     tomado de un contador bajo bloqueo: sin saltos ni duplicados y nunca desde el navegador.
--   · Las visitas existentes reciben su orden y su número en orden de fecha de ingreso.
--   · La orden guarda el motivo de ingreso y los problemas que reporta el cliente
--     (ingresar_visita_ot). El mecánico se asigna después: operador_id pasa a ser opcional.
--   · avanzar_visita sigue insertando la orden al asignar al mecánico: un trigger convierte ese
--     insert en la actualización de la orden que ya existe, sin reescribir avanzar_visita.

create table privado.correlativo_ot (
  id boolean primary key default true check (id),
  ultimo integer not null check (ultimo >= 0)
);
revoke all on privado.correlativo_ot from public, anon, authenticated, service_role;

alter table public.ordenes_trabajo
  alter column operador_id drop not null,
  alter column descripcion set default '',
  add column numero integer,
  add column motivo_ingreso text,
  add column problemas_reportados text,
  add constraint ordenes_trabajo_motivo check (
    (motivo_ingreso is null or length(motivo_ingreso) between 3 and 500)
    and (problemas_reportados is null or length(problemas_reportados) between 1 and 2000)
  );

-- Visitas anteriores sin orden: la orden se crea con la fecha de ingreso y sin mecánico.
insert into public.ordenes_trabajo (visita_id, vehiculo_id, cliente_id, operador_id, descripcion, placa, creada)
select v.id, v.vehiculo_id, v.cliente_id, null, '', ve.placa, v.ingreso
from public.visitas v
join public.vehiculos ve on ve.id = v.vehiculo_id
where not exists (select 1 from public.ordenes_trabajo o where o.visita_id = v.id);

-- Numeración de todas las órdenes por fecha de ingreso de su visita.
with numerada as (
  select o.id, row_number() over (order by v.ingreso, v.id) as n
  from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
)
update public.ordenes_trabajo o set numero = numerada.n from numerada where numerada.id = o.id;

insert into privado.correlativo_ot (id, ultimo)
values (true, coalesce((select max(numero) from public.ordenes_trabajo), 0));

alter table public.ordenes_trabajo
  alter column numero set not null,
  add constraint ordenes_trabajo_numero_positivo check (numero > 0),
  add constraint ordenes_trabajo_numero_unico unique (numero),
  add column codigo text generated always as (
    'OT-' || case when numero < 1000000 then lpad(numero::text, 6, '0') else numero::text end
  ) stored;

-- ---------------------------------------------------------------- Número y una orden por visita
create function privado.ot_antes_de_insertar() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_existente uuid;
begin
  select id into v_existente from public.ordenes_trabajo where visita_id = new.visita_id for update;
  if found then
    -- La orden nació con el ingreso: la asignación del mecánico la completa.
    update public.ordenes_trabajo set
      operador_id = coalesce(new.operador_id, operador_id),
      descripcion = case when btrim(coalesce(new.descripcion, '')) <> '' then new.descripcion else descripcion end,
      placa = coalesce(new.placa, placa),
      garantia_dias = coalesce(new.garantia_dias, garantia_dias),
      garantia_hasta = coalesce(new.garantia_hasta, garantia_hasta),
      finalizada = coalesce(new.finalizada, finalizada),
      legacy_id = coalesce(legacy_id, new.legacy_id)
    where id = v_existente;
    return null;
  end if;
  update privado.correlativo_ot set ultimo = ultimo + 1 where id returning ultimo into new.numero;
  return new;
end $$;
revoke all on function privado.ot_antes_de_insertar() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_numero before insert on public.ordenes_trabajo
  for each row execute function privado.ot_antes_de_insertar();

-- El número y la visita de una orden no cambian nunca.
create function privado.ot_numero_fijo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.numero is distinct from old.numero or new.visita_id is distinct from old.visita_id then
    raise exception 'El número de la orden de trabajo no se puede cambiar' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.ot_numero_fijo() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_numero_fijo before update on public.ordenes_trabajo
  for each row execute function privado.ot_numero_fijo();

-- Cada visita nueva crea su orden de trabajo.
create function privado.ot_desde_visita() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.ordenes_trabajo (visita_id, vehiculo_id, cliente_id, operador_id, descripcion, placa, creada)
  select new.id, new.vehiculo_id, new.cliente_id, null, '', v.placa, new.ingreso
  from public.vehiculos v where v.id = new.vehiculo_id;
  return null;
end $$;
revoke all on function privado.ot_desde_visita() from public, anon, authenticated, service_role;
create trigger visitas_crear_orden after insert on public.visitas
  for each row execute function privado.ot_desde_visita();

-- ---------------------------------------------------------------- Motivo de ingreso
create function privado.texto_ingreso_ot(p_motivo text, p_problemas text) returns jsonb
language plpgsql immutable set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_problemas text := nullif(btrim(coalesce(p_problemas, '')), '');
begin
  if length(v_motivo) not between 3 and 500 then
    raise exception 'Escribe el motivo de ingreso (3 a 500 caracteres)' using errcode = '22023';
  end if;
  if length(v_problemas) > 2000 then
    raise exception 'Los problemas que reporta el cliente admiten hasta 2000 caracteres' using errcode = '22023';
  end if;
  return jsonb_build_object('motivo', v_motivo, 'problemas', v_problemas);
end $$;
revoke all on function privado.texto_ingreso_ot(text, text) from public, anon, authenticated, service_role;

-- Ingreso con orden de trabajo: el acta de ingreso de siempre más el motivo y los problemas.
create function public.ingresar_visita_ot(p jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_texto jsonb;
  v_visita uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_texto := privado.texto_ingreso_ot(p->>'motivo_ingreso', p->>'problemas_reportados');
  v_visita := public.ingresar_visita(p);
  update public.ordenes_trabajo
  set motivo_ingreso = v_texto->>'motivo', problemas_reportados = v_texto->>'problemas'
  where visita_id = v_visita;
  return v_visita;
end $$;

-- Corrige el motivo y los problemas mientras el vehículo no se entrega.
create function public.actualizar_ingreso_ot(p_orden uuid, p_motivo text, p_problemas text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_texto jsonb;
  v_salida timestamptz;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_texto := privado.texto_ingreso_ot(p_motivo, p_problemas);
  select v.salida into v_salida
  from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
  where o.id = p_orden for update of o;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_salida is not null then
    raise exception 'El vehículo ya se entregó; el motivo de ingreso no se corrige' using errcode = '22023';
  end if;
  update public.ordenes_trabajo
  set motivo_ingreso = v_texto->>'motivo', problemas_reportados = v_texto->>'problemas'
  where id = p_orden;
end $$;

revoke all on function public.ingresar_visita_ot(jsonb), public.actualizar_ingreso_ot(uuid, text, text)
  from public, anon, service_role;
grant execute on function public.ingresar_visita_ot(jsonb), public.actualizar_ingreso_ot(uuid, text, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207020200_ot_estados.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207020300_ot_bahias_mecanicos.sql
-- ---------------------------------------------------------------------

-- PT-21.3 · Bahía o ubicación, fecha prometida y varios mecánicos por orden.
--   · bahias: patio, bahía 1, bahía 2, elevador y lavado (se administran en PT-11). Una bahía
--     «exclusiva» recibe un solo vehículo a la vez; el patio recibe varios.
--   · La orden guarda su bahía y la fecha prometida al cliente; vencida = fecha pasada sin terminar.
--   · ot_mecanicos: varios mecánicos por orden y uno responsable. Quitar a un mecánico lo marca
--     como retirado (nada se borra). El responsable es también operador_id de la orden y de la
--     visita, así avanzar_visita y la lectura del mecánico siguen funcionando.

create table public.bahias (
  id uuid primary key default gen_random_uuid(),
  nombre text not null unique check (length(btrim(nombre)) between 2 and 40),
  orden integer not null default 0,
  exclusiva boolean not null default true,
  activo boolean not null default true
);
insert into public.bahias (nombre, orden, exclusiva) values
  ('Patio', 1, false), ('Bahía 1', 2, true), ('Bahía 2', 3, true), ('Elevador', 4, true), ('Lavado', 5, true);

alter table public.bahias enable row level security;
revoke all on public.bahias from public, anon, authenticated, service_role;
grant select on public.bahias to authenticated;
create policy bahias_lectura on public.bahias for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_bahias after insert or update or delete on public.bahias
  for each row execute function privado.registrar_auditoria();

alter table public.ordenes_trabajo
  add column bahia_id uuid references public.bahias(id),
  add column fecha_prometida timestamptz;

create table public.ot_mecanicos (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  mecanico_id uuid not null references public.perfiles(id),
  responsable boolean not null default false,
  asignado timestamptz not null default now(),
  asignado_por uuid references public.perfiles(id),
  retirado timestamptz,
  retirado_por uuid references public.perfiles(id),
  check (retirado is null or retirado >= asignado),
  check (not (responsable and retirado is not null))
);
create unique index ot_mecanicos_activo on public.ot_mecanicos (orden_id, mecanico_id) where retirado is null;
create unique index ot_mecanicos_responsable on public.ot_mecanicos (orden_id) where responsable;
create index ot_mecanicos_mecanico on public.ot_mecanicos (mecanico_id) where retirado is null;

-- Los responsables actuales pasan a la lista de mecánicos de su orden.
insert into public.ot_mecanicos (orden_id, mecanico_id, responsable, asignado)
select o.id, o.operador_id, true, o.creada from public.ordenes_trabajo o where o.operador_id is not null;

alter table public.ot_mecanicos enable row level security;
revoke all on public.ot_mecanicos from public, anon, authenticated, service_role;
grant select on public.ot_mecanicos to authenticated;
create trigger auditoria_ot_mecanicos after insert or update or delete on public.ot_mecanicos
  for each row execute function privado.registrar_auditoria();

-- ---------------------------------------------------------------- Quién trabaja la orden
create or replace function privado.mecanico_de_ot(p_orden uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ot_mecanicos m
                 where m.orden_id = p_orden and m.mecanico_id = auth.uid() and m.retirado is null)
    or exists (select 1 from public.ordenes_trabajo o where o.id = p_orden and o.operador_id = auth.uid())
$$;
revoke all on function privado.mecanico_de_ot(uuid) from public, anon, authenticated, service_role;
grant execute on function privado.mecanico_de_ot(uuid) to authenticated;

create policy ot_mecanicos_lectura on public.ot_mecanicos for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(orden_id))
);
-- Cada mecánico asignado (no solo el responsable) ve su orden.
drop policy ordenes_lectura on public.ordenes_trabajo;
create policy ordenes_lectura on public.ordenes_trabajo for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(id))
);

-- El responsable que fija avanzar_visita al generar la orden entra en la lista.
create function privado.ot_responsable_en_lista() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.operador_id is null or new.operador_id is not distinct from old.operador_id then
    return null;
  end if;
  if exists (select 1 from public.ot_mecanicos where orden_id = new.id and mecanico_id = new.operador_id
             and responsable) then
    return null;
  end if;
  update public.ot_mecanicos set responsable = false where orden_id = new.id and responsable;
  update public.ot_mecanicos set responsable = true
  where orden_id = new.id and mecanico_id = new.operador_id and retirado is null;
  if not found then
    insert into public.ot_mecanicos (orden_id, mecanico_id, responsable, asignado_por)
    values (new.id, new.operador_id, true, auth.uid());
  end if;
  return null;
end $$;
revoke all on function privado.ot_responsable_en_lista() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_responsable after update of operador_id on public.ordenes_trabajo
  for each row execute function privado.ot_responsable_en_lista();

-- ---------------------------------------------------------------- Asignación de mecánicos
create function public.asignar_mecanicos_ot(p_orden uuid, p_mecanicos uuid[], p_responsable uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_lista uuid[] := coalesce((select array_agg(distinct m) from unnest(p_mecanicos) m where m is not null), '{}');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = v_orden.visita_id for update;
  if v_visita.salida is not null or v_orden.estado in ('terminado', 'entregado', 'cancelado') then
    raise exception 'La orden % ya no admite cambios de mecánicos', v_orden.codigo using errcode = '22023';
  end if;
  if cardinality(v_lista) > 6 then
    raise exception 'Asigna hasta 6 mecánicos por orden' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(v_lista) m where not exists (
      select 1 from public.perfiles p where p.id = m and p.rol = 'mecanico' and p.activo)) then
    raise exception 'Selecciona mecánicos activos' using errcode = '22023';
  end if;
  if (cardinality(v_lista) = 0) <> (p_responsable is null)
     or (p_responsable is not null and not p_responsable = any (v_lista)) then
    raise exception 'Elige al responsable entre los mecánicos asignados' using errcode = '22023';
  end if;
  if p_responsable is null and v_visita.estado = 'en_proceso' then
    raise exception 'Una orden en curso necesita un mecánico responsable' using errcode = '22023';
  end if;

  update public.ot_mecanicos set responsable = false
  where orden_id = p_orden and responsable and mecanico_id is distinct from p_responsable;
  update public.ot_mecanicos set retirado = now(), retirado_por = auth.uid()
  where orden_id = p_orden and retirado is null and not (mecanico_id = any (v_lista));
  insert into public.ot_mecanicos (orden_id, mecanico_id, asignado_por)
  select p_orden, m, auth.uid() from unnest(v_lista) m
  where not exists (select 1 from public.ot_mecanicos x where x.orden_id = p_orden and x.mecanico_id = m
                    and x.retirado is null);
  update public.ot_mecanicos set responsable = true
  where orden_id = p_orden and mecanico_id = p_responsable and retirado is null and not responsable;
  update public.ordenes_trabajo set operador_id = p_responsable
  where id = p_orden and operador_id is distinct from p_responsable;
  update public.visitas set operador_id = p_responsable
  where id = v_visita.id and operador_id is distinct from p_responsable;
end $$;

-- ---------------------------------------------------------------- Bahía y fecha prometida
create function public.ubicar_ot(p_orden uuid, p_bahia uuid, p_fecha_prometida timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_bahia public.bahias;
  v_ocupa text;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = v_orden.visita_id;
  if v_visita.salida is not null then
    raise exception 'El vehículo de la orden % ya salió del taller', v_orden.codigo using errcode = '22023';
  end if;
  if p_bahia is not null and p_bahia is distinct from v_orden.bahia_id then
    select * into v_bahia from public.bahias where id = p_bahia and activo for update;
    if not found then
      raise exception 'Selecciona una bahía activa' using errcode = '22023';
    end if;
    if v_bahia.exclusiva then
      select o.codigo || ' (' || o.placa || ')' into v_ocupa
      from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
      where o.bahia_id = p_bahia and o.id <> p_orden and v.salida is null
      limit 1;
      if v_ocupa is not null then
        raise exception '% está ocupada por la orden %', v_bahia.nombre, v_ocupa using errcode = '22023';
      end if;
    end if;
  end if;
  if p_fecha_prometida is not null and p_fecha_prometida is distinct from v_orden.fecha_prometida
     and (p_fecha_prometida < v_visita.ingreso or p_fecha_prometida > now() + interval '1 year') then
    raise exception 'La fecha prometida debe ser posterior al ingreso y dentro de un año' using errcode = '22023';
  end if;
  update public.ordenes_trabajo set bahia_id = p_bahia, fecha_prometida = p_fecha_prometida
  where id = p_orden and (bahia_id, fecha_prometida) is distinct from (p_bahia, p_fecha_prometida);
end $$;

-- ---------------------------------------------------------------- Tablero con bahías y mecánicos
create or replace function public.tablero_taller_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total_abiertas', (select count(*) from public.visitas where salida is null),
    'total_entregadas', (select count(*) from public.visitas where salida is not null),
    'bahias', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'nombre', b.nombre, 'exclusiva', b.exclusiva,
          'ocupada_por', (select jsonb_agg(jsonb_build_object('visita_id', o.visita_id, 'codigo', o.codigo,
                'placa', o.placa) order by o.numero)
              from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
              where o.bahia_id = b.id and v.salida is null))
        order by b.orden, b.nombre)
      from public.bahias b where b.activo
    ), '[]'::jsonb),
    'abiertas', coalesce((
      select jsonb_agg(f order by f.ingreso, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde, o.bahia_id, b.nombre as bahia, o.fecha_prometida,
          (o.fecha_prometida < now() and o.estado not in ('terminado', 'entregado', 'cancelado')) as vencida,
          coalesce((select jsonb_agg(p.nombre order by m.responsable desc, p.nombre)
            from public.ot_mecanicos m join public.perfiles p on p.id = m.mecanico_id
            where m.orden_id = o.id and m.retirado is null), '[]'::jsonb) as mecanicos
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        left join public.bahias b on b.id = o.bahia_id
        where v.salida is null
        order by v.ingreso, v.id limit 120
      ) f
    ), '[]'::jsonb),
    'entregadas', coalesce((
      select jsonb_agg(f order by f.salida desc, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde, null::uuid as bahia_id, null::text as bahia,
          o.fecha_prometida, false as vencida, '[]'::jsonb as mecanicos
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        where v.salida is not null
        order by v.salida desc, v.id limit 20
      ) f
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.asignar_mecanicos_ot(uuid, uuid[], uuid), public.ubicar_ot(uuid, uuid, timestamptz)
  from public, anon, service_role;
grant execute on function public.asignar_mecanicos_ot(uuid, uuid[], uuid), public.ubicar_ot(uuid, uuid, timestamptz)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207020400_ot_eventos.sql
-- ---------------------------------------------------------------------

-- PT-21.4 · Línea de tiempo de la orden de trabajo (bitácora inmutable).
--   · ot_eventos guarda cada hecho de la orden con usuario y hora: apertura, cambio de estado
--     (con su nota), asignación de mecánicos, bahía y fecha prometida, cotización, cobro, actas
--     y notas. La escriben triggers sobre las tablas existentes, así cualquier camino (avanzar_visita,
--     cambiar_estado_ot, cotizaciones, caja) queda registrado sin reescribir esas funciones.
--   · No se edita ni se borra: un trigger lo impide incluso a las funciones de la base.
--   · El mecánico ve la línea de tiempo de sus órdenes sin cotizaciones ni cobros (sin importes).
--   · Las órdenes anteriores reciben sus hechos conocidos con su fecha original y sin usuario,
--     marcados como «registro anterior a la bitácora»; no se inventan transiciones.

create table public.ot_eventos (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  tipo text not null check (tipo in ('apertura', 'estado', 'asignacion', 'ubicacion', 'cotizacion', 'cobro',
    'acta', 'nota')),
  estado_anterior text,
  estado_nuevo text,
  detalle text not null default '' check (length(detalle) <= 600),
  actor_id uuid references public.perfiles(id),
  registrado timestamptz not null default now(),
  historico boolean not null default false
);
create index ot_eventos_orden on public.ot_eventos (orden_id, registrado, id);

alter table public.ot_eventos enable row level security;
revoke all on public.ot_eventos from public, anon, authenticated, service_role;
grant select on public.ot_eventos to authenticated;
create policy ot_eventos_lectura on public.ot_eventos for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and tipo not in ('cotizacion', 'cobro')
      and privado.mecanico_de_ot(orden_id))
);
create trigger auditoria_ot_eventos after insert or update or delete on public.ot_eventos
  for each row execute function privado.registrar_auditoria();

create function privado.ot_eventos_inmutables() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'La línea de tiempo de la orden no se modifica ni se borra' using errcode = '22023';
end $$;
revoke all on function privado.ot_eventos_inmutables() from public, anon, authenticated, service_role;
create trigger ot_eventos_inmutables before update or delete on public.ot_eventos
  for each row execute function privado.ot_eventos_inmutables();
create trigger ot_eventos_sin_vaciar before truncate on public.ot_eventos
  for each statement execute function privado.ot_eventos_inmutables();

create function privado.registrar_evento_ot(p_orden uuid, p_tipo text, p_detalle text,
  p_anterior text default null, p_nuevo text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.ot_eventos (orden_id, tipo, estado_anterior, estado_nuevo, detalle, actor_id)
  select p_orden, p_tipo, p_anterior, p_nuevo, left(coalesce(p_detalle, ''), 600), p.id
  from (select 1) x left join public.perfiles p on p.id = auth.uid();
$$;
revoke all on function privado.registrar_evento_ot(uuid, text, text, text, text)
  from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- Hechos de la orden
create function privado.ot_evento_orden() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_nota text;
  v_bahia text;
begin
  if tg_op = 'INSERT' then
    perform privado.registrar_evento_ot(new.id, 'apertura', 'Orden ' || new.codigo || ' abierta con el ingreso del vehículo',
      null, new.estado);
    return null;
  end if;
  if new.estado is distinct from old.estado then
    v_nota := nullif(current_setting('sefting.ot_nota', true), '');
    perform set_config('sefting.ot_nota', '', true);
    perform privado.registrar_evento_ot(new.id, 'estado',
      case when new.estado = 'cancelado' then 'Motivo: ' || new.motivo_cancelacion else coalesce(v_nota, '') end,
      old.estado, new.estado);
  end if;
  if (new.bahia_id, new.fecha_prometida) is distinct from (old.bahia_id, old.fecha_prometida) then
    select nombre into v_bahia from public.bahias where id = new.bahia_id;
    perform privado.registrar_evento_ot(new.id, 'ubicacion',
      'Bahía: ' || coalesce(v_bahia, 'sin asignar') || ' · Fecha prometida: ' ||
      coalesce(to_char(new.fecha_prometida at time zone 'America/Lima', 'DD/MM/YYYY HH24:MI'), 'sin fecha'));
  end if;
  if btrim(new.descripcion) <> '' and new.descripcion is distinct from old.descripcion then
    perform privado.registrar_evento_ot(new.id, 'nota', 'Instrucciones de trabajo: ' || new.descripcion);
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_orden() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_eventos after insert or update on public.ordenes_trabajo
  for each row execute function privado.ot_evento_orden();

create function privado.ot_evento_mecanico() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_nombre text;
begin
  select nombre into v_nombre from public.perfiles where id = new.mecanico_id;
  if tg_op = 'INSERT' then
    perform privado.registrar_evento_ot(new.orden_id, 'asignacion',
      'Asignado: ' || v_nombre || case when new.responsable then ' (responsable)' else '' end);
  elsif new.retirado is not null and old.retirado is null then
    perform privado.registrar_evento_ot(new.orden_id, 'asignacion', 'Retirado de la orden: ' || v_nombre);
  elsif new.responsable and not old.responsable then
    perform privado.registrar_evento_ot(new.orden_id, 'asignacion', 'Responsable: ' || v_nombre);
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_mecanico() from public, anon, authenticated, service_role;
create trigger ot_mecanicos_eventos after insert or update on public.ot_mecanicos
  for each row execute function privado.ot_evento_mecanico();

create function privado.ot_evento_cotizacion() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden uuid;
begin
  if new.visita_id is null or (tg_op = 'UPDATE' and new.estado is not distinct from old.estado) then
    return null;
  end if;
  select id into v_orden from public.ordenes_trabajo where visita_id = new.visita_id;
  if v_orden is not null then
    perform privado.registrar_evento_ot(v_orden, 'cotizacion',
      'Cotización ' || new.codigo || ' v' || new.version || ': ' || new.estado ||
      ' · Total S/ ' || to_char(new.total, 'FM999999990.00') ||
      case when new.estado = 'rechazada' and new.motivo_rechazo is not null then ' · ' || new.motivo_rechazo else '' end);
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_cotizacion() from public, anon, authenticated, service_role;
create trigger cotizaciones_erp_eventos_ot after insert or update on public.cotizaciones_erp
  for each row execute function privado.ot_evento_cotizacion();

create function privado.ot_evento_cobro() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden uuid;
begin
  select o.id into v_orden from public.ventas_taller v join public.ordenes_trabajo o on o.visita_id = v.visita_id
  where v.id = new.venta_id;
  if v_orden is not null then
    perform privado.registrar_evento_ot(v_orden, 'cobro',
      'Cobro S/ ' || to_char(new.importe, 'FM999999990.00') || ' (' || new.medio || ')');
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_cobro() from public, anon, authenticated, service_role;
create trigger ventas_taller_cobros_eventos_ot after insert on public.ventas_taller_cobros
  for each row execute function privado.ot_evento_cobro();

create function privado.ot_evento_acta() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden uuid;
begin
  select id into v_orden from public.ordenes_trabajo where visita_id = new.visita_id;
  if v_orden is not null then
    perform privado.registrar_evento_ot(v_orden, 'acta',
      case new.tipo when 'ingreso' then 'Acta de ingreso registrada' else 'Acta de salida y conformidad registrada' end
      || ' · ' || new.kilometraje || ' km');
  end if;
  return null;
end $$;
revoke all on function privado.ot_evento_acta() from public, anon, authenticated, service_role;
create trigger actas_eventos_ot after insert on public.actas
  for each row execute function privado.ot_evento_acta();

-- ---------------------------------------------------------------- Notas
create function public.agregar_nota_ot(p_orden uuid, p_nota text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_nota text := btrim(coalesce(p_nota, ''));
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_nota) not between 2 and 500 then
    raise exception 'Escribe una nota de 2 a 500 caracteres' using errcode = '22023';
  end if;
  perform 1 from public.ordenes_trabajo where id = p_orden;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_rol = 'mecanico' and not privado.mecanico_de_ot(p_orden) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.registrar_evento_ot(p_orden, 'nota', v_nota);
end $$;
revoke all on function public.agregar_nota_ot(uuid, text) from public, anon, service_role;
grant execute on function public.agregar_nota_ot(uuid, text) to authenticated;

-- Nombres de quienes aparecen en las líneas de tiempo (ventas y caja no leen perfiles).
create function public.nombres_actores_ot(p_ids uuid[]) returns table (id uuid, nombre text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.nombre from public.perfiles p
  where privado.rol_sistema() is not null and cardinality(p_ids) <= 100 and p.id = any (p_ids)
    and exists (select 1 from public.ot_eventos e where e.actor_id = p.id)
$$;
revoke all on function public.nombres_actores_ot(uuid[]) from public, anon, service_role;
grant execute on function public.nombres_actores_ot(uuid[]) to authenticated;

-- ---------------------------------------------------------------- Órdenes anteriores
insert into public.ot_eventos (orden_id, tipo, estado_nuevo, detalle, registrado, historico)
select o.id, 'apertura', null, 'Ingreso del vehículo (registro anterior a la bitácora)', v.ingreso, true
from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id;

insert into public.ot_eventos (orden_id, tipo, detalle, registrado, historico)
select o.id, 'acta',
  case a.tipo when 'ingreso' then 'Acta de ingreso registrada' else 'Acta de salida y conformidad registrada' end
    || ' · ' || a.kilometraje || ' km (registro anterior a la bitácora)', a.registrada, true
from public.actas a join public.ordenes_trabajo o on o.visita_id = a.visita_id;

insert into public.ot_eventos (orden_id, tipo, detalle, registrado, historico)
select o.id, 'cotizacion', 'Cotización ' || q.codigo || ' registrada (registro anterior a la bitácora)', q.creada, true
from public.cotizaciones_erp q join public.ordenes_trabajo o on o.visita_id = q.visita_id;

insert into public.ot_eventos (orden_id, tipo, detalle, registrado, historico)
select o.id, 'cobro', 'Cobro S/ ' || to_char(c.importe, 'FM999999990.00') || ' (' || c.medio ||
  ') (registro anterior a la bitácora)', c.registrado, true
from public.ventas_taller_cobros c join public.ventas_taller v on v.id = c.venta_id
join public.ordenes_trabajo o on o.visita_id = v.visita_id;

insert into public.ot_eventos (orden_id, tipo, estado_nuevo, detalle, registrado, historico)
select o.id, 'estado', o.estado, 'Estado al iniciar la bitácora', o.estado_desde, true
from public.ordenes_trabajo o;

-- ---------------------------------------------------------------------
-- 20261207020500_ot_dias_taller.sql
-- ---------------------------------------------------------------------

-- PT-21.5 · Días en taller y vehículos sin recoger.
--   · Días en taller: días calendario de Lima desde el ingreso hasta hoy (o hasta la salida).
--   · Sin recoger: orden Terminada (o Cancelada) cuyo vehículo sigue en el taller; los días se
--     cuentan desde que terminó. Pasados los días de gracia aparece en la alerta del tablero.
--   · parametros_taller guarda los días de gracia (lo cambia administración). El cobro de cochera
--     por día queda pendiente de decisión del negocio: no se cobra nada automáticamente.

create table public.parametros_taller (
  id uuid primary key default gen_random_uuid(),
  unico boolean not null default true unique check (unico),
  dias_gracia_recojo integer not null default 3 check (dias_gracia_recojo between 0 and 60),
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);
insert into public.parametros_taller (dias_gracia_recojo) values (3);
alter table public.parametros_taller enable row level security;
revoke all on public.parametros_taller from public, anon, authenticated, service_role;
grant select on public.parametros_taller to authenticated;
create policy parametros_taller_lectura on public.parametros_taller for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_parametros_taller after insert or update or delete on public.parametros_taller
  for each row execute function privado.registrar_auditoria();

create function public.actualizar_parametros_taller(p_dias_gracia integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración cambia los parámetros del taller' using errcode = '42501';
  end if;
  if p_dias_gracia is null or p_dias_gracia not between 0 and 60 then
    raise exception 'Los días de gracia van de 0 a 60' using errcode = '22023';
  end if;
  update public.parametros_taller set dias_gracia_recojo = p_dias_gracia, actualizado = now(),
    actualizado_por = auth.uid()
  where unico;
end $$;
revoke all on function public.actualizar_parametros_taller(integer) from public, anon, service_role;
grant execute on function public.actualizar_parametros_taller(integer) to authenticated;

-- Días calendario de Lima entre dos instantes.
create function privado.dias_lima(p_desde timestamptz, p_hasta timestamptz) returns integer
language sql stable set search_path = '' as $$
  select ((p_hasta at time zone 'America/Lima')::date - (p_desde at time zone 'America/Lima')::date)
$$;
revoke all on function privado.dias_lima(timestamptz, timestamptz) from public, anon, authenticated, service_role;

-- Vehículos terminados o cancelados que siguen en el taller, con sus días desde que terminaron.
create function privado.sin_recoger() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(f order by f.dias_sin_recoger desc, f.codigo), '[]'::jsonb) from (
    select v.id as visita_id, o.codigo, ve.placa, o.estado, c.nombre as cliente, c.telefono,
      coalesce(case when o.estado = 'terminado' then o.finalizada else o.cancelada end, o.estado_desde) as desde,
      privado.dias_lima(coalesce(case when o.estado = 'terminado' then o.finalizada else o.cancelada end,
        o.estado_desde), now()) as dias_sin_recoger,
      privado.dias_lima(coalesce(case when o.estado = 'terminado' then o.finalizada else o.cancelada end,
        o.estado_desde), now()) > p.dias_gracia_recojo as fuera_de_gracia
    from public.ordenes_trabajo o
    join public.visitas v on v.id = o.visita_id
    join public.vehiculos ve on ve.id = v.vehiculo_id
    join public.clientes c on c.id = v.cliente_id
    cross join public.parametros_taller p
    where v.salida is null and o.estado in ('terminado', 'cancelado') and p.unico
  ) f
$$;
revoke all on function privado.sin_recoger() from public, anon, authenticated, service_role;

create function public.vehiculos_sin_recoger_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return privado.sin_recoger();
end $$;
revoke all on function public.vehiculos_sin_recoger_erp() from public, anon, service_role;
grant execute on function public.vehiculos_sin_recoger_erp() to authenticated;

-- ---------------------------------------------------------------- Tablero con días
create or replace function public.tablero_taller_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'total_abiertas', (select count(*) from public.visitas where salida is null),
    'total_entregadas', (select count(*) from public.visitas where salida is not null),
    'dias_gracia', (select dias_gracia_recojo from public.parametros_taller where unico),
    'sin_recoger', privado.sin_recoger(),
    'bahias', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'nombre', b.nombre, 'exclusiva', b.exclusiva,
          'ocupada_por', (select jsonb_agg(jsonb_build_object('visita_id', o.visita_id, 'codigo', o.codigo,
                'placa', o.placa) order by o.numero)
              from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
              where o.bahia_id = b.id and v.salida is null))
        order by b.orden, b.nombre)
      from public.bahias b where b.activo
    ), '[]'::jsonb),
    'abiertas', coalesce((
      select jsonb_agg(f order by f.ingreso, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde, o.bahia_id, b.nombre as bahia, o.fecha_prometida,
          (o.fecha_prometida < now() and o.estado not in ('terminado', 'entregado', 'cancelado')) as vencida,
          privado.dias_lima(v.ingreso, now()) as dias_taller,
          case when o.estado in ('terminado', 'cancelado') then privado.dias_lima(
            coalesce(case when o.estado = 'terminado' then o.finalizada else o.cancelada end, o.estado_desde), now())
          end as dias_sin_recoger,
          coalesce((select jsonb_agg(p.nombre order by m.responsable desc, p.nombre)
            from public.ot_mecanicos m join public.perfiles p on p.id = m.mecanico_id
            where m.orden_id = o.id and m.retirado is null), '[]'::jsonb) as mecanicos
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        left join public.bahias b on b.id = o.bahia_id
        where v.salida is null
        order by v.ingreso, v.id limit 120
      ) f
    ), '[]'::jsonb),
    'entregadas', coalesce((
      select jsonb_agg(f order by f.salida desc, f.visita_id) from (
        select v.id as visita_id, o.id as orden_id, o.codigo, ve.placa, o.estado, v.estado as estado_visita,
          v.ingreso, v.salida, o.estado_desde, null::uuid as bahia_id, null::text as bahia,
          o.fecha_prometida, false as vencida, privado.dias_lima(v.ingreso, v.salida) as dias_taller,
          null::integer as dias_sin_recoger, '[]'::jsonb as mecanicos
        from public.visitas v
        join public.ordenes_trabajo o on o.visita_id = v.id
        join public.vehiculos ve on ve.id = v.vehiculo_id
        where v.salida is not null
        order by v.salida desc, v.id limit 20
      ) f
    ), '[]'::jsonb)
  );
end $$;

-- ---------------------------------------------------------------------
-- 20261207020600_ot_piezas_retiradas.sql
-- ---------------------------------------------------------------------

-- PT-23.2 · Piezas retiradas del vehículo.
--   · ot_piezas_retiradas: descripción, cantidad, unidad y si el cliente se las lleva. El acta de
--     salida las lista. Una pieza mal registrada se anula con motivo (nada se borra).
--   · Registran administración, ventas y los mecánicos asignados a la orden, mientras el
--     vehículo siga en el taller. Cada registro y anulación queda en la línea de tiempo.
--   · No mueve inventario: el consumo de repuestos con stock es PT-04.

create table public.ot_piezas_retiradas (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  descripcion text not null check (length(btrim(descripcion)) between 2 and 240),
  cantidad numeric(8,3) not null check (cantidad > 0 and cantidad <= 9999),
  unidad text not null default 'unidad' check (length(btrim(unidad)) between 1 and 12),
  cliente_se_lleva boolean not null,
  observacion text check (observacion is null or length(observacion) between 1 and 300),
  registrada timestamptz not null default now(),
  registrada_por uuid references public.perfiles(id),
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text,
  check ((anulada is null) = (motivo_anulacion is null)),
  check (motivo_anulacion is null or length(motivo_anulacion) between 3 and 240)
);
create index ot_piezas_retiradas_orden on public.ot_piezas_retiradas (orden_id, registrada);

alter table public.ot_piezas_retiradas enable row level security;
revoke all on public.ot_piezas_retiradas from public, anon, authenticated, service_role;
grant select on public.ot_piezas_retiradas to authenticated;
create policy ot_piezas_retiradas_lectura on public.ot_piezas_retiradas for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(orden_id))
);
create trigger auditoria_ot_piezas_retiradas after insert or update or delete on public.ot_piezas_retiradas
  for each row execute function privado.registrar_auditoria();

create function public.registrar_pieza_retirada(p_orden uuid, p_descripcion text, p_cantidad numeric,
  p_unidad text, p_cliente_se_lleva boolean, p_observacion text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
  v_unidad text := coalesce(nullif(btrim(coalesce(p_unidad, '')), ''), 'unidad');
  v_observacion text := nullif(btrim(coalesce(p_observacion, '')), '');
  v_id uuid;
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_descripcion) not between 2 and 240 or length(v_unidad) > 12 or length(v_observacion) > 300
     or p_cantidad is null or p_cantidad <= 0 or p_cantidad > 9999 or scale(p_cantidad) > 3
     or p_cliente_se_lleva is null then
    raise exception 'Revisa la descripción, la cantidad, la unidad y si el cliente se lleva la pieza'
      using errcode = '22023';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if v_rol = 'mecanico' and not privado.mecanico_de_ot(p_orden) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_orden.estado in ('entregado', 'cancelado')
     or exists (select 1 from public.visitas v where v.id = v_orden.visita_id and v.salida is not null) then
    raise exception 'La orden % ya no admite piezas retiradas', v_orden.codigo using errcode = '22023';
  end if;
  if (select count(*) from public.ot_piezas_retiradas where orden_id = p_orden and anulada is null) >= 50 then
    raise exception 'Registra hasta 50 piezas retiradas por orden' using errcode = '22023';
  end if;
  insert into public.ot_piezas_retiradas (orden_id, descripcion, cantidad, unidad, cliente_se_lleva, observacion,
    registrada_por)
  values (p_orden, v_descripcion, p_cantidad, v_unidad, p_cliente_se_lleva, v_observacion, auth.uid())
  returning id into v_id;
  perform privado.registrar_evento_ot(p_orden, 'nota', 'Pieza retirada: ' || trim_scale(p_cantidad)::text
    || ' ' || v_unidad || ' · ' || v_descripcion
    || case when p_cliente_se_lleva then ' (el cliente se la lleva)' else ' (queda en el taller)' end);
  return v_id;
end $$;

create function public.anular_pieza_retirada(p_pieza uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_pieza public.ot_piezas_retiradas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_pieza from public.ot_piezas_retiradas where id = p_pieza for update;
  if not found or v_pieza.anulada is not null then
    raise exception 'Pieza no encontrada o ya anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
             where o.id = v_pieza.orden_id and v.salida is not null) then
    raise exception 'El vehículo ya salió: la pieza figura en el acta de salida' using errcode = '22023';
  end if;
  update public.ot_piezas_retiradas set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_pieza;
  perform privado.registrar_evento_ot(v_pieza.orden_id, 'nota',
    'Pieza retirada anulada: ' || v_pieza.descripcion || ' · ' || v_motivo);
end $$;

revoke all on function public.registrar_pieza_retirada(uuid, text, numeric, text, boolean, text),
  public.anular_pieza_retirada(uuid, text) from public, anon, service_role;
grant execute on function public.registrar_pieza_retirada(uuid, text, numeric, text, boolean, text),
  public.anular_pieza_retirada(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207020700_ot_control_calidad.sql
-- ---------------------------------------------------------------------

-- PT-23.1 · Checklist de calidad antes de Terminado.
--   · control_calidad_puntos: plantilla de puntos de control (administración la edita; la pantalla
--     completa de configuración es PT-11).
--   · registrar_control_calidad: quien controla (administración o ventas) revisa todos los puntos
--     activos y firma con su usuario. Si todo está conforme, la orden pasa a Terminado; si algún
--     punto falla, vuelve a En reparación con lo que hay que corregir. Cada control queda guardado
--     y no se modifica.
--   · Regla en la base: la visita no pasa de «en_proceso» a «listo» (orden Terminada) sin un
--     control aprobado vigente, sea cual sea el camino (avanzar_visita o cambiar_estado_ot).

create table public.control_calidad_puntos (
  id uuid primary key default gen_random_uuid(),
  orden integer not null default 0,
  descripcion text not null unique check (length(btrim(descripcion)) between 3 and 160),
  activo boolean not null default true
);
insert into public.control_calidad_puntos (orden, descripcion) values
  (1, 'Trabajos solicitados realizados'),
  (2, 'Sin fugas de aceite, refrigerante ni combustible'),
  (3, 'Pernos, tuercas y abrazaderas ajustados'),
  (4, 'Niveles de fluidos correctos'),
  (5, 'Tablero sin luces de falla encendidas'),
  (6, 'Prueba de ruta o de funcionamiento realizada'),
  (7, 'Herramientas y trapos retirados del vehículo'),
  (8, 'Vehículo limpio: volante, asiento y tapiz sin grasa');

alter table public.control_calidad_puntos enable row level security;
revoke all on public.control_calidad_puntos from public, anon, authenticated, service_role;
grant select on public.control_calidad_puntos to authenticated;
create policy control_calidad_puntos_lectura on public.control_calidad_puntos for select to authenticated
  using ((select privado.rol_sistema()) is not null);
create trigger auditoria_control_calidad_puntos after insert or update or delete on public.control_calidad_puntos
  for each row execute function privado.registrar_auditoria();

create table public.ot_controles_calidad (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  resultado text not null check (resultado in ('aprobado', 'rechazado')),
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  observacion text check (observacion is null or length(observacion) between 1 and 500),
  controlado_por uuid not null references public.perfiles(id),
  firmante_nombre text not null,
  registrado timestamptz not null default now()
);
create index ot_controles_calidad_orden on public.ot_controles_calidad (orden_id, registrado);
alter table public.ot_controles_calidad enable row level security;
revoke all on public.ot_controles_calidad from public, anon, authenticated, service_role;
grant select on public.ot_controles_calidad to authenticated;
create policy ot_controles_calidad_lectura on public.ot_controles_calidad for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(orden_id))
);
create trigger auditoria_ot_controles_calidad after insert or update or delete on public.ot_controles_calidad
  for each row execute function privado.registrar_auditoria();
create function privado.ot_controles_calidad_inmutables() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'El control de calidad registrado no se modifica ni se borra' using errcode = '22023';
end $$;
revoke all on function privado.ot_controles_calidad_inmutables() from public, anon, authenticated, service_role;
create trigger ot_controles_calidad_inmutables before update or delete on public.ot_controles_calidad
  for each row execute function privado.ot_controles_calidad_inmutables();
create trigger ot_controles_calidad_sin_truncar before truncate on public.ot_controles_calidad
  for each statement execute function privado.ot_controles_calidad_inmutables();

alter table public.ordenes_trabajo add column calidad_aprobada_id uuid references public.ot_controles_calidad(id);

-- Volver a reparación invalida el control aprobado.
create function privado.ot_calidad_vigente() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.estado in ('en_reparacion', 'esperando_repuestos') and old.estado is distinct from new.estado then
    new.calidad_aprobada_id := null;
  end if;
  return new;
end $$;
revoke all on function privado.ot_calidad_vigente() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_calidad_vigente before update of estado on public.ordenes_trabajo
  for each row execute function privado.ot_calidad_vigente();

-- Sin control aprobado, la orden no queda Terminada (una orden cancelada la rechaza su propio trigger).
create function privado.exigir_control_calidad() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.estado = 'en_proceso' and new.estado = 'listo' and not exists (
      select 1 from public.ordenes_trabajo o where o.visita_id = new.id
        and (o.calidad_aprobada_id is not null or o.cancelada is not null)) then
    raise exception 'Registra el control de calidad completo y firmado antes de terminar la orden'
      using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.exigir_control_calidad() from public, anon, authenticated, service_role;
create trigger visitas_exigir_control_calidad before update of estado on public.visitas
  for each row execute function privado.exigir_control_calidad();

-- ---------------------------------------------------------------- Registrar el control
create function public.registrar_control_calidad(p_orden uuid, p_items jsonb, p_observacion text, p_firma boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_orden public.ordenes_trabajo;
  v_visita public.visitas;
  v_observacion text := nullif(btrim(coalesce(p_observacion, '')), '');
  v_items jsonb := '[]'::jsonb;
  v_punto public.control_calidad_puntos;
  v_item jsonb;
  v_fallas text[] := '{}';
  v_nota text;
  v_id uuid;
  v_resultado text;
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas registran el control de calidad' using errcode = '42501';
  end if;
  if p_firma is distinct from true then
    raise exception 'Confirma con tu firma que revisaste el vehículo' using errcode = '22023';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or length(v_observacion) > 500 then
    raise exception 'Revisa los puntos del control de calidad' using errcode = '22023';
  end if;
  select * into v_orden from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = v_orden.visita_id for update;
  if v_visita.estado <> 'en_proceso' or v_orden.estado not in ('en_reparacion', 'control_calidad') then
    raise exception 'La orden % no está lista para el control de calidad', v_orden.codigo using errcode = '22023';
  end if;
  if (select count(*) from jsonb_array_elements(p_items)) <>
     (select count(*) from public.control_calidad_puntos where activo) then
    raise exception 'Completa todos los puntos del control de calidad' using errcode = '22023';
  end if;
  for v_punto in select * from public.control_calidad_puntos where activo order by orden, descripcion loop
    select e into v_item from jsonb_array_elements(p_items) e where e->>'punto_id' = v_punto.id::text limit 1;
    if v_item is null or jsonb_typeof(v_item->'ok') is distinct from 'boolean' then
      raise exception 'Completa todos los puntos del control de calidad' using errcode = '22023';
    end if;
    v_nota := nullif(btrim(coalesce(v_item->>'nota', '')), '');
    if length(v_nota) > 300 then
      raise exception 'La nota de cada punto admite hasta 300 caracteres' using errcode = '22023';
    end if;
    if not (v_item->>'ok')::boolean then
      if v_nota is null then
        raise exception 'Describe qué falla en «%»', v_punto.descripcion using errcode = '22023';
      end if;
      v_fallas := v_fallas || (v_punto.descripcion || ': ' || v_nota);
    end if;
    v_items := v_items || jsonb_build_array(jsonb_build_object('punto_id', v_punto.id,
      'descripcion', v_punto.descripcion, 'ok', (v_item->>'ok')::boolean, 'nota', v_nota));
  end loop;

  v_resultado := case when cardinality(v_fallas) = 0 then 'aprobado' else 'rechazado' end;
  insert into public.ot_controles_calidad (orden_id, resultado, items, observacion, controlado_por, firmante_nombre)
  select p_orden, v_resultado, v_items, v_observacion, p.id, p.nombre from public.perfiles p where p.id = auth.uid()
  returning id into v_id;

  if v_resultado = 'aprobado' then
    if v_orden.estado = 'en_reparacion' then
      perform set_config('sefting.ot_nota', 'Pasa a control de calidad', true);
      update public.ordenes_trabajo set estado = 'control_calidad', estado_desde = now() where id = p_orden;
    end if;
    update public.ordenes_trabajo set calidad_aprobada_id = v_id where id = p_orden;
    perform set_config('sefting.ot_nota', 'Control de calidad aprobado' ||
      coalesce(': ' || v_observacion, ''), true);
    perform public.avanzar_visita(jsonb_build_object('id', v_visita.id, 'estado', 'listo'));
  else
    perform set_config('sefting.ot_nota', 'Control de calidad observado. Corregir: ' ||
      array_to_string(v_fallas, '; '), true);
    if v_orden.estado = 'control_calidad' then
      update public.ordenes_trabajo set estado = 'en_reparacion', estado_desde = now() where id = p_orden;
    else
      perform privado.registrar_evento_ot(p_orden, 'nota', current_setting('sefting.ot_nota', true));
      perform set_config('sefting.ot_nota', '', true);
    end if;
  end if;
  return v_resultado;
end $$;

-- ---------------------------------------------------------------- Plantilla
create function public.guardar_punto_calidad(p_id uuid, p_descripcion text, p_orden integer, p_activo boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración edita los puntos de control' using errcode = '42501';
  end if;
  if length(v_descripcion) not between 3 and 160 or p_orden is null or p_orden not between 0 and 999
     or p_activo is null then
    raise exception 'Escribe el punto de control (3 a 160 caracteres) y su orden (0 a 999)' using errcode = '22023';
  end if;
  if exists (select 1 from public.control_calidad_puntos where lower(descripcion) = lower(v_descripcion)
             and id is distinct from p_id) then
    raise exception 'Ese punto de control ya existe' using errcode = '22023';
  end if;
  if p_id is null then
    insert into public.control_calidad_puntos (descripcion, orden, activo) values (v_descripcion, p_orden, p_activo)
    returning id into v_id;
  else
    update public.control_calidad_puntos set descripcion = v_descripcion, orden = p_orden, activo = p_activo
    where id = p_id returning id into v_id;
    if v_id is null then
      raise exception 'Punto de control no encontrado' using errcode = '22023';
    end if;
  end if;
  if not exists (select 1 from public.control_calidad_puntos where activo) then
    raise exception 'Deja al menos un punto de control activo' using errcode = '22023';
  end if;
  return v_id;
end $$;

revoke all on function public.registrar_control_calidad(uuid, jsonb, text, boolean),
  public.guardar_punto_calidad(uuid, text, integer, boolean) from public, anon, service_role;
grant execute on function public.registrar_control_calidad(uuid, jsonb, text, boolean),
  public.guardar_punto_calidad(uuid, text, integer, boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207020750_ot_eventos_secuencia.sql
-- ---------------------------------------------------------------------

-- PT-21.4 (corrección) · Orden estable de la línea de tiempo.
-- Los hechos de una misma transacción comparten la hora (now()), y desempatar por el id aleatorio
-- los mostraba en cualquier orden (por ejemplo, el acta antes de la apertura). La secuencia guarda
-- el orden real de registro.
-- Agregar la columna no dispara los triggers de fila, así que la bitácora sigue intacta.

alter table public.ot_eventos add column secuencia bigint generated always as identity;
create index ot_eventos_orden_secuencia on public.ot_eventos (orden_id, secuencia);

-- ---------------------------------------------------------------------
-- 20261207020800_ot_tareas.sql
-- ---------------------------------------------------------------------

-- PT-22.1 · Tareas de la orden de trabajo con tiempo estándar.
--   · tiempos_estandar: minutos estándar de cada servicio del catálogo (productos de tipo «servicio»).
--     Va en su propia tabla para no tocar el catálogo importado; administración lo fija.
--   · ot_tareas: tareas de la orden (descripción, servicio, mecánico, minutos estándar y estado).
--     Ventas o administración las agregan; si eligen un servicio, se copian su nombre y su tiempo
--     estándar. Una tarea mal registrada se anula con motivo, nunca se borra.

create table public.tiempos_estandar (
  id uuid primary key default gen_random_uuid(),
  producto_id text not null unique references public.productos(legacy_id),
  minutos integer not null check (minutos between 1 and 6000),
  actualizado timestamptz not null default now(),
  actualizado_por uuid references public.perfiles(id)
);
alter table public.tiempos_estandar enable row level security;
revoke all on public.tiempos_estandar from public, anon, authenticated, service_role;
grant select on public.tiempos_estandar to authenticated;
create policy tiempos_estandar_lectura on public.tiempos_estandar for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor'));
create trigger auditoria_tiempos_estandar after insert or update or delete on public.tiempos_estandar
  for each row execute function privado.registrar_auditoria();

create table public.ot_tareas (
  id uuid primary key default gen_random_uuid(),
  orden_id uuid not null references public.ordenes_trabajo(id),
  descripcion text not null check (length(btrim(descripcion)) between 3 and 240),
  producto_id text references public.productos(legacy_id),
  mecanico_id uuid references public.perfiles(id),
  minutos_estandar integer not null check (minutos_estandar between 1 and 6000),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'en_curso', 'terminada', 'anulada')),
  creada timestamptz not null default now(),
  creada_por uuid references public.perfiles(id),
  terminada timestamptz,
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text,
  check ((estado = 'terminada') = (terminada is not null)),
  check ((estado = 'anulada') = (anulada is not null and motivo_anulacion is not null))
);
create index ot_tareas_orden on public.ot_tareas (orden_id, creada);
create index ot_tareas_mecanico on public.ot_tareas (mecanico_id) where estado in ('pendiente', 'en_curso');
alter table public.ot_tareas enable row level security;
revoke all on public.ot_tareas from public, anon, authenticated, service_role;
grant select on public.ot_tareas to authenticated;
create policy ot_tareas_lectura on public.ot_tareas for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor', 'caja')
  or ((select privado.rol_sistema()) = 'mecanico' and privado.mecanico_de_ot(orden_id))
);
create trigger auditoria_ot_tareas after insert or update or delete on public.ot_tareas
  for each row execute function privado.registrar_auditoria();

-- La orden admite tareas mientras no esté terminada, entregada ni cancelada.
create function privado.orden_admite_tareas(p_orden uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
    where o.id = p_orden and v.salida is null
      and o.estado in ('pendiente', 'en_diagnostico', 'en_reparacion', 'esperando_repuestos', 'control_calidad'));
$$;
revoke all on function privado.orden_admite_tareas(uuid) from public, anon, authenticated, service_role;

-- El mecánico de una tarea debe estar asignado (vigente) a la orden.
create function privado.mecanico_asignado(p_orden uuid, p_mecanico uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.ot_mecanicos m where m.orden_id = p_orden and m.mecanico_id = p_mecanico
      and m.retirado is null)
    or exists (select 1 from public.ordenes_trabajo o where o.id = p_orden and o.operador_id = p_mecanico);
$$;
revoke all on function privado.mecanico_asignado(uuid, uuid) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- Tiempo estándar del catálogo
create function public.fijar_tiempo_estandar(p_producto text, p_minutos integer)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración fija el tiempo estándar de los servicios' using errcode = '42501';
  end if;
  if p_minutos is null or p_minutos not between 1 and 6000 then
    raise exception 'El tiempo estándar va de 1 a 6000 minutos' using errcode = '22023';
  end if;
  if not exists (select 1 from public.productos where legacy_id = p_producto and tipo = 'servicio') then
    raise exception 'Elige un servicio del catálogo' using errcode = '22023';
  end if;
  insert into public.tiempos_estandar (producto_id, minutos, actualizado_por)
  values (p_producto, p_minutos, auth.uid())
  on conflict (producto_id) do update
    set minutos = excluded.minutos, actualizado = now(), actualizado_por = excluded.actualizado_por;
end $$;

-- Servicios activos con su tiempo estándar (para elegirlos al crear tareas y para fijar tiempos).
create function public.servicios_tiempo_estandar_erp()
returns table (id text, nombre text, categoria text, minutos integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return query
    select p.legacy_id, p.nombre, p.categoria, t.minutos
    from public.productos p left join public.tiempos_estandar t on t.producto_id = p.legacy_id
    where p.tipo = 'servicio' and p.activo
    order by p.nombre, p.legacy_id
    limit 1000;
end $$;

-- ---------------------------------------------------------------- Tareas
create function public.agregar_tarea_ot(p_orden uuid, p_descripcion text, p_producto text, p_mecanico uuid,
  p_minutos integer) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_descripcion text := nullif(btrim(coalesce(p_descripcion, '')), '');
  v_producto public.productos;
  v_minutos integer := p_minutos;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas agregan tareas' using errcode = '42501';
  end if;
  perform 1 from public.ordenes_trabajo where id = p_orden for update;
  if not found then
    raise exception 'Orden de trabajo no encontrada' using errcode = '22023';
  end if;
  if not privado.orden_admite_tareas(p_orden) then
    raise exception 'La orden ya no admite tareas' using errcode = '22023';
  end if;
  if nullif(p_producto, '') is not null then
    select * into v_producto from public.productos where legacy_id = p_producto and tipo = 'servicio' and activo;
    if not found then
      raise exception 'Elige un servicio activo del catálogo' using errcode = '22023';
    end if;
    v_descripcion := coalesce(v_descripcion, v_producto.nombre);
    if v_minutos is null then
      select minutos into v_minutos from public.tiempos_estandar where producto_id = p_producto;
    end if;
  end if;
  if v_descripcion is null or length(v_descripcion) not between 3 and 240 then
    raise exception 'Describe la tarea (3 a 240 caracteres)' using errcode = '22023';
  end if;
  if v_minutos is null or v_minutos not between 1 and 6000 then
    raise exception 'Indica el tiempo estándar de la tarea (1 a 6000 minutos)' using errcode = '22023';
  end if;
  if p_mecanico is not null and not privado.mecanico_asignado(p_orden, p_mecanico) then
    raise exception 'El mecánico de la tarea debe estar asignado a la orden' using errcode = '22023';
  end if;
  insert into public.ot_tareas (orden_id, descripcion, producto_id, mecanico_id, minutos_estandar, creada_por)
  values (p_orden, v_descripcion, v_producto.legacy_id, p_mecanico, v_minutos, auth.uid())
  returning id into v_id;
  perform privado.registrar_evento_ot(p_orden, 'nota',
    'Tarea agregada: ' || v_descripcion || ' (' || v_minutos || ' min estándar)');
  return v_id;
end $$;

create function public.actualizar_tarea_ot(p_tarea uuid, p_mecanico uuid, p_minutos integer)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tarea public.ot_tareas;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas cambian las tareas' using errcode = '42501';
  end if;
  select * into v_tarea from public.ot_tareas where id = p_tarea for update;
  if not found then
    raise exception 'Tarea no encontrada' using errcode = '22023';
  end if;
  if v_tarea.estado not in ('pendiente', 'en_curso') or not privado.orden_admite_tareas(v_tarea.orden_id) then
    raise exception 'La tarea ya no se puede cambiar' using errcode = '22023';
  end if;
  if p_minutos is null or p_minutos not between 1 and 6000 then
    raise exception 'Indica el tiempo estándar de la tarea (1 a 6000 minutos)' using errcode = '22023';
  end if;
  if p_mecanico is not null and not privado.mecanico_asignado(v_tarea.orden_id, p_mecanico) then
    raise exception 'El mecánico de la tarea debe estar asignado a la orden' using errcode = '22023';
  end if;
  update public.ot_tareas set mecanico_id = p_mecanico, minutos_estandar = p_minutos where id = p_tarea;
end $$;

create function public.anular_tarea_ot(p_tarea uuid, p_motivo text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tarea public.ot_tareas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Solo administración o ventas anulan tareas' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_tarea from public.ot_tareas where id = p_tarea for update;
  if not found then
    raise exception 'Tarea no encontrada' using errcode = '22023';
  end if;
  if v_tarea.estado = 'anulada' then
    raise exception 'La tarea ya está anulada' using errcode = '22023';
  end if;
  if v_tarea.estado = 'terminada' or not privado.orden_admite_tareas(v_tarea.orden_id) then
    raise exception 'La tarea ya no se puede anular' using errcode = '22023';
  end if;
  update public.ot_tareas set estado = 'anulada', anulada = now(), anulada_por = auth.uid(),
    motivo_anulacion = v_motivo where id = p_tarea;
  perform privado.registrar_evento_ot(v_tarea.orden_id, 'nota',
    'Tarea anulada: ' || v_tarea.descripcion || ' · ' || v_motivo);
end $$;

revoke all on function public.fijar_tiempo_estandar(text, integer), public.servicios_tiempo_estandar_erp(),
  public.agregar_tarea_ot(uuid, text, text, uuid, integer),
  public.actualizar_tarea_ot(uuid, uuid, integer),
  public.anular_tarea_ot(uuid, text) from public, anon, service_role;
grant execute on function public.fijar_tiempo_estandar(text, integer), public.servicios_tiempo_estandar_erp(),
  public.agregar_tarea_ot(uuid, text, text, uuid, integer),
  public.actualizar_tarea_ot(uuid, uuid, integer),
  public.anular_tarea_ot(uuid, text) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207020900_ot_tiempos.sql
-- ---------------------------------------------------------------------

-- PT-22.2 · Cronómetro por mecánico.
--   · ot_tiempos: tramos de trabajo (tarea, mecánico, inicio, fin). Un mecánico tiene a lo sumo un
--     cronómetro activo (índice único parcial); pausar o terminar cierra el tramo.
--   · El mecánico asignado a la orden inicia, pausa y termina sus tareas desde el celular. Si la tarea
--     no tenía mecánico, queda a su nombre al iniciarla. Administración o ventas también pueden
--     terminar una tarea (por ejemplo, si el mecánico olvidó hacerlo).
--   · Si la orden sale de diagnóstico o reparación (espera repuestos, pasa a calidad, se cancela),
--     los cronómetros abiertos de sus tareas se cierran solos.
--   · Los tramos no se modifican salvo para cerrarlos una vez; nunca se borran.

create table public.ot_tiempos (
  id uuid primary key default gen_random_uuid(),
  tarea_id uuid not null references public.ot_tareas(id),
  mecanico_id uuid not null references public.perfiles(id),
  inicio timestamptz not null default now(),
  fin timestamptz,
  cerrado_por text check (cerrado_por in ('pausa', 'terminada', 'orden')),
  check (fin is null or fin >= inicio),
  check ((fin is null) = (cerrado_por is null))
);
create unique index ot_tiempos_un_activo on public.ot_tiempos (mecanico_id) where fin is null;
create index ot_tiempos_tarea on public.ot_tiempos (tarea_id, inicio);
create index ot_tiempos_inicio on public.ot_tiempos (inicio);
alter table public.ot_tiempos enable row level security;
revoke all on public.ot_tiempos from public, anon, authenticated, service_role;
grant select on public.ot_tiempos to authenticated;
create policy ot_tiempos_lectura on public.ot_tiempos for select to authenticated using (
  (select privado.rol_sistema()) in ('admin', 'vendedor')
  or ((select privado.rol_sistema()) = 'mecanico' and mecanico_id = (select auth.uid()))
);
create trigger auditoria_ot_tiempos after insert or update or delete on public.ot_tiempos
  for each row execute function privado.registrar_auditoria();

create function privado.ot_tiempos_proteger() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.fin is not null
     or (new.tarea_id, new.mecanico_id, new.inicio) is distinct from (old.tarea_id, old.mecanico_id, old.inicio) then
    raise exception 'Los tiempos registrados no se modifican ni se borran' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.ot_tiempos_proteger() from public, anon, authenticated, service_role;
create trigger ot_tiempos_proteger before update or delete on public.ot_tiempos
  for each row execute function privado.ot_tiempos_proteger();

-- Al salir la orden del trabajo activo, se cierran sus cronómetros.
create function privado.ot_cerrar_tiempos() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.estado is distinct from old.estado and new.estado not in ('en_diagnostico', 'en_reparacion') then
    update public.ot_tiempos t set fin = now(), cerrado_por = 'orden'
    from public.ot_tareas ta where ta.id = t.tarea_id and ta.orden_id = new.id and t.fin is null;
  end if;
  return null;
end $$;
revoke all on function privado.ot_cerrar_tiempos() from public, anon, authenticated, service_role;
create trigger ordenes_trabajo_cerrar_tiempos after update of estado on public.ordenes_trabajo
  for each row execute function privado.ot_cerrar_tiempos();

-- ---------------------------------------------------------------- Cronómetro
create function public.iniciar_tarea_ot(p_tarea uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_tarea public.ot_tareas;
  v_estado text;
  v_activa text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'mecanico' then
    raise exception 'Solo el mecánico registra su tiempo' using errcode = '42501';
  end if;
  select * into v_tarea from public.ot_tareas where id = p_tarea for update;
  if not found or not privado.mecanico_asignado(v_tarea.orden_id, auth.uid()) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_tarea.mecanico_id is not null and v_tarea.mecanico_id <> auth.uid() then
    raise exception 'La tarea está asignada a otro mecánico' using errcode = '22023';
  end if;
  if v_tarea.estado not in ('pendiente', 'en_curso') then
    raise exception 'La tarea ya está terminada o anulada' using errcode = '22023';
  end if;
  select estado into v_estado from public.ordenes_trabajo where id = v_tarea.orden_id;
  if v_estado not in ('en_diagnostico', 'en_reparacion') then
    raise exception 'La orden no está en diagnóstico ni en reparación' using errcode = '22023';
  end if;
  select ta.descripcion into v_activa from public.ot_tiempos t join public.ot_tareas ta on ta.id = t.tarea_id
  where t.mecanico_id = auth.uid() and t.fin is null;
  if found then
    raise exception 'Ya tienes un cronómetro activo en «%». Páusalo antes de iniciar otro', v_activa
      using errcode = '22023';
  end if;
  insert into public.ot_tiempos (tarea_id, mecanico_id) values (p_tarea, auth.uid());
  update public.ot_tareas set estado = 'en_curso', mecanico_id = auth.uid() where id = p_tarea;
end $$;

create function public.pausar_tarea_ot(p_tarea uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'mecanico' then
    raise exception 'Solo el mecánico registra su tiempo' using errcode = '42501';
  end if;
  update public.ot_tiempos set fin = now(), cerrado_por = 'pausa'
  where tarea_id = p_tarea and mecanico_id = auth.uid() and fin is null;
  if not found then
    raise exception 'No tienes un cronómetro activo en esta tarea' using errcode = '22023';
  end if;
end $$;

create function public.terminar_tarea_ot(p_tarea uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_tarea public.ot_tareas;
begin
  if v_rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_tarea from public.ot_tareas where id = p_tarea for update;
  if not found or (v_rol = 'mecanico' and not privado.mecanico_asignado(v_tarea.orden_id, auth.uid())) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_rol = 'mecanico' and v_tarea.mecanico_id is not null and v_tarea.mecanico_id <> auth.uid() then
    raise exception 'La tarea está asignada a otro mecánico' using errcode = '22023';
  end if;
  if v_tarea.estado not in ('pendiente', 'en_curso') then
    raise exception 'La tarea ya está terminada o anulada' using errcode = '22023';
  end if;
  update public.ot_tiempos set fin = now(), cerrado_por = 'terminada' where tarea_id = p_tarea and fin is null;
  update public.ot_tareas set estado = 'terminada', terminada = now(),
    mecanico_id = coalesce(mecanico_id, case when v_rol = 'mecanico' then auth.uid() end)
  where id = p_tarea;
  perform privado.registrar_evento_ot(v_tarea.orden_id, 'nota', 'Tarea terminada: ' || v_tarea.descripcion);
end $$;

-- Tareas abiertas del mecánico con el tiempo que ya lleva cada una y su cronómetro activo.
create function public.mis_tareas_erp()
returns table (id uuid, orden_id uuid, visita_id uuid, codigo text, placa text, descripcion text,
  minutos_estandar integer, estado text, segundos_reales bigint, activo_desde timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'mecanico' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return query
    select ta.id, o.id, o.visita_id, o.codigo, o.placa, ta.descripcion, ta.minutos_estandar, ta.estado,
      coalesce((select sum(extract(epoch from coalesce(t.fin, now()) - t.inicio))::bigint
                from public.ot_tiempos t where t.tarea_id = ta.id and t.mecanico_id = auth.uid()), 0),
      (select t.inicio from public.ot_tiempos t where t.tarea_id = ta.id and t.mecanico_id = auth.uid()
         and t.fin is null)
    from public.ot_tareas ta
    join public.ordenes_trabajo o on o.id = ta.orden_id
    join public.visitas v on v.id = o.visita_id
    where ta.estado in ('pendiente', 'en_curso') and v.salida is null
      and (ta.mecanico_id = auth.uid() or (ta.mecanico_id is null and privado.mecanico_asignado(o.id, auth.uid())))
      and o.estado in ('en_diagnostico', 'en_reparacion', 'esperando_repuestos', 'pendiente')
    order by o.codigo, ta.creada;
end $$;

revoke all on function public.iniciar_tarea_ot(uuid), public.pausar_tarea_ot(uuid), public.terminar_tarea_ot(uuid),
  public.mis_tareas_erp() from public, anon, service_role;
grant execute on function public.iniciar_tarea_ot(uuid), public.pausar_tarea_ot(uuid), public.terminar_tarea_ot(uuid),
  public.mis_tareas_erp() to authenticated;

-- ---------------------------------------------------------------------
-- 20261207021000_ot_productividad.sql
-- ---------------------------------------------------------------------

-- PT-22.3 · Reporte de productividad.
--   · Horas reales (cronómetro) contra estimadas (tiempo estándar) por mecánico, por mes (Lima) y por
--     servicio.
--   · Una tarea cuenta en el mes en que se terminó. Si varios mecánicos trabajaron en ella, su tiempo
--     estándar se reparte en proporción al tiempo real de cada uno. Las tareas terminadas sin tiempo
--     registrado se informan aparte y no entran en la eficiencia.
--   · Eficiencia = minutos estándar / minutos reales × 100 (más de 100 % es más rápido que el estándar).
--   · Costo de mano de obra = horas registradas en el mes × costo por hora, si administración lo
--     configura (alimenta la utilidad de PT-07).

alter table public.parametros_taller
  add column costo_hora_mano_obra numeric(12,2) check (costo_hora_mano_obra between 0 and 10000);

create function public.actualizar_costo_hora_taller(p_costo numeric)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración configura el costo por hora' using errcode = '42501';
  end if;
  if p_costo is not null and (p_costo < 0 or p_costo > 10000 or scale(p_costo) > 2) then
    raise exception 'El costo por hora va de 0 a 10000 soles, con hasta 2 decimales' using errcode = '22023';
  end if;
  update public.parametros_taller set costo_hora_mano_obra = p_costo, actualizado = now(),
    actualizado_por = auth.uid() where unico;
end $$;

create function public.productividad_taller_erp(p_mes date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde timestamptz;
  v_hasta timestamptz;
  v_costo numeric;
  v_mecanicos jsonb;
  v_servicios jsonb;
  v_sin_tiempo integer;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo administración ve el reporte de productividad' using errcode = '42501';
  end if;
  if p_mes is null or p_mes < date '2020-01-01' or p_mes > (now() at time zone 'America/Lima')::date + 31 then
    raise exception 'Elige un mes válido' using errcode = '22023';
  end if;
  v_desde := date_trunc('month', p_mes)::timestamp at time zone 'America/Lima';
  v_hasta := (date_trunc('month', p_mes) + interval '1 month')::timestamp at time zone 'America/Lima';
  select costo_hora_mano_obra into v_costo from public.parametros_taller where unico;

  with tramos as (
    select t.tarea_id, t.mecanico_id, t.inicio,
      extract(epoch from coalesce(t.fin, now()) - t.inicio) / 60.0 as minutos
    from public.ot_tiempos t
  ),
  terminadas as (
    select ta.id, ta.minutos_estandar, ta.producto_id, ta.descripcion
    from public.ot_tareas ta
    where ta.estado = 'terminada' and ta.terminada >= v_desde and ta.terminada < v_hasta
  ),
  reales as (
    select tr.tarea_id, tr.mecanico_id, sum(tr.minutos) as minutos
    from tramos tr join terminadas te on te.id = tr.tarea_id
    group by tr.tarea_id, tr.mecanico_id
  ),
  totales as (
    select tarea_id, sum(minutos) as minutos from reales group by tarea_id having sum(minutos) > 0
  ),
  reparto as (
    select r.mecanico_id, r.tarea_id, r.minutos as reales,
      te.minutos_estandar * r.minutos / tot.minutos as estandar
    from reales r join totales tot on tot.tarea_id = r.tarea_id join terminadas te on te.id = r.tarea_id
  ),
  registrados as (
    select mecanico_id, sum(minutos) as minutos from tramos
    where inicio >= v_desde and inicio < v_hasta group by mecanico_id
  ),
  por_mecanico as (
    select coalesce(re.mecanico_id, rg.mecanico_id) as mecanico_id,
      coalesce(rg.minutos, 0) as registrados,
      coalesce(re.tareas, 0) as tareas,
      coalesce(re.estandar, 0) as estandar,
      coalesce(re.reales, 0) as reales
    from (select mecanico_id, count(*) as tareas, sum(estandar) as estandar, sum(reales) as reales
          from reparto group by mecanico_id) re
    full join registrados rg on rg.mecanico_id = re.mecanico_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'mecanico_id', pm.mecanico_id,
      'nombre', coalesce(p.nombre, 'Mecánico'),
      'horas_registradas', round(pm.registrados / 60.0, 2),
      'tareas', pm.tareas,
      'horas_estandar', round(pm.estandar / 60.0, 2),
      'horas_reales', round(pm.reales / 60.0, 2),
      'eficiencia', case when pm.reales > 0 then round(pm.estandar / pm.reales * 100, 1) end,
      'costo', case when v_costo is not null then round(pm.registrados / 60.0 * v_costo, 2) end
    ) order by coalesce(p.nombre, ''), pm.mecanico_id), '[]'::jsonb)
  into v_mecanicos
  from por_mecanico pm left join public.perfiles p on p.id = pm.mecanico_id;

  with tramos as (
    select t.tarea_id, extract(epoch from coalesce(t.fin, now()) - t.inicio) / 60.0 as minutos
    from public.ot_tiempos t
  ),
  terminadas as (
    select ta.id, ta.minutos_estandar, ta.producto_id,
      coalesce((select sum(tr.minutos) from tramos tr where tr.tarea_id = ta.id), 0) as reales
    from public.ot_tareas ta
    where ta.estado = 'terminada' and ta.terminada >= v_desde and ta.terminada < v_hasta
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'producto_id', s.producto_id,
      'servicio', s.servicio,
      'tareas', s.tareas,
      'horas_estandar', round(s.estandar / 60.0, 2),
      'horas_reales', round(s.reales / 60.0, 2),
      'eficiencia', case when s.reales > 0 then round(s.estandar / s.reales * 100, 1) end
    ) order by s.servicio) filter (where s.tareas > 0), '[]'::jsonb),
    coalesce(sum(s.sin_tiempo), 0)
  into v_servicios, v_sin_tiempo
  from (
    select te.producto_id, coalesce(pr.nombre, 'Tareas libres (sin servicio)') as servicio,
      count(*) filter (where te.reales > 0) as tareas,
      coalesce(sum(te.minutos_estandar) filter (where te.reales > 0), 0) as estandar,
      coalesce(sum(te.reales), 0) as reales,
      count(*) filter (where te.reales = 0) as sin_tiempo
    from terminadas te left join public.productos pr on pr.legacy_id = te.producto_id
    group by te.producto_id, pr.nombre
  ) s;

  return jsonb_build_object(
    'mes', to_char(date_trunc('month', p_mes), 'YYYY-MM'),
    'costo_hora', v_costo,
    'mecanicos', v_mecanicos,
    'servicios', v_servicios,
    'tareas_sin_tiempo', v_sin_tiempo
  );
end $$;

revoke all on function public.actualizar_costo_hora_taller(numeric), public.productividad_taller_erp(date)
  from public, anon, service_role;
grant execute on function public.actualizar_costo_hora_taller(numeric), public.productividad_taller_erp(date)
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
      ('20261207020100','ot_numero_ingreso'),
      ('20261207020200','ot_estados'),
      ('20261207020300','ot_bahias_mecanicos'),
      ('20261207020400','ot_eventos'),
      ('20261207020500','ot_dias_taller'),
      ('20261207020600','ot_piezas_retiradas'),
      ('20261207020700','ot_control_calidad'),
      ('20261207020750','ot_eventos_secuencia'),
      ('20261207020800','ot_tareas'),
      ('20261207020900','ot_tiempos'),
      ('20261207021000','ot_productividad');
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

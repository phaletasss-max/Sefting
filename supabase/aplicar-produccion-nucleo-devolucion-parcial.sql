-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101400_nucleo_devolucion_parcial.sql … 20261207101400_nucleo_devolucion_parcial.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.guardar_solicitud_devolucion_parcial_erp(uuid,uuid,text,jsonb)') is not null) then
    raise exception 'Falta una migración anterior (20261207101300_solicitudes_devolucion_parcial). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.devoluciones_parciales_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101400_nucleo_devolucion_parcial.sql
-- ---------------------------------------------------------------------

-- PT-09.2: núcleo PRIVADO de ejecución de la primera devolución parcial.
-- No exponer por RPC hasta integrar CxC, estado de cuenta, reportes, cobros y NC.
-- Alcance inicial: PEN mostrador directo, sin CPE, sin adelantos. Reembolso solo efectivo.
create table privado.devoluciones_parciales_erp (
  id uuid primary key references privado.solicitudes_devolucion_parcial_erp(id),
  venta_id uuid not null unique references public.ventas_taller(id),
  operador_id uuid not null references public.perfiles(id),
  base_cent bigint not null check(base_cent>=0),
  igv_cent bigint not null check(igv_cent>=0),
  reembolso_cent bigint not null check(reembolso_cent>=0),
  reduccion_deuda_cent bigint not null check(reduccion_deuda_cent>=0),
  movimiento_caja_id uuid unique references public.caja_movimientos(id),
  registrada timestamptz not null default now(),
  check(base_cent+igv_cent=reembolso_cent+reduccion_deuda_cent),
  check((reembolso_cent=0)=(movimiento_caja_id is null))
);
create table privado.devoluciones_parciales_lineas_erp (
  devolucion_id uuid not null references privado.devoluciones_parciales_erp(id),
  linea_id uuid not null references public.ventas_taller_items(id),
  cantidad_mil bigint not null check(cantidad_mil>0),
  base_cent bigint not null check(base_cent>=0),
  igv_cent bigint not null check(igv_cent>=0),
  origen_id uuid not null references public.movimientos_stock_erp(id),
  movimiento_id uuid unique references public.movimientos_stock_erp(id),
  primary key(devolucion_id,linea_id)
);
create table privado.devoluciones_parciales_cobros_erp (
  devolucion_id uuid not null references privado.devoluciones_parciales_erp(id),
  cobro_id uuid not null references public.ventas_taller_cobros(id),
  importe_cent bigint not null check(importe_cent>0),
  primary key(devolucion_id,cobro_id)
);
alter table privado.devoluciones_parciales_erp enable row level security;
alter table privado.devoluciones_parciales_lineas_erp enable row level security;
alter table privado.devoluciones_parciales_cobros_erp enable row level security;
revoke all on privado.devoluciones_parciales_erp,privado.devoluciones_parciales_lineas_erp,
  privado.devoluciones_parciales_cobros_erp from public,anon,authenticated,service_role;

-- Guardia temporal: una venta con devolución ejecutada no entra en el flujo antiguo.
-- No se usará en producción mientras el núcleo siga privado. Sustituir por validaciones
-- de saldo neto y emisión de NC parcial cuando sus dependencias estén completas.
create function privado.proteger_venta_devolucion_parcial() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_venta uuid;
begin
  if tg_table_name='ventas_taller' then v_venta:=old.id;
  else v_venta:=new.venta_id; end if;
  perform 1 from public.ventas_taller where id=v_venta for update;
  if exists(select 1 from privado.devoluciones_parciales_erp d where d.venta_id=v_venta) then
    raise exception 'Venta con devolución parcial: requiere el flujo de conciliación' using errcode='22023';
  end if;
  return new;
end $$;
create trigger proteger_venta_dev_parcial before update of anulada,moneda,subtotal,igv on public.ventas_taller
  for each row execute function privado.proteger_venta_devolucion_parcial();
create trigger proteger_cobro_dev_parcial before insert on public.ventas_taller_cobros
  for each row execute function privado.proteger_venta_devolucion_parcial();
create trigger proteger_cpe_dev_parcial before insert on public.cpe_ventas_erp
  for each row execute function privado.proteger_venta_devolucion_parcial();
revoke all on function privado.proteger_venta_devolucion_parcial() from public,anon,authenticated,service_role;

create function privado.ejecutar_devolucion_parcial_erp(p_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  s privado.solicitudes_devolucion_parcial_erp;
  d privado.devoluciones_parciales_erp;
  v_ctx jsonb;
  v_prop jsonb;
  v_partida jsonb;
  v_linea public.ventas_taller_items;
  v_origen public.movimientos_stock_erp;
  v_cobro public.ventas_taller_cobros;
  v_reembolso bigint;
  v_pendiente bigint;
  v_asignado bigint;
  v_turno uuid;
  v_caja uuid;
  v_mov uuid;
  v_numero bigint;
begin
  if v_actor is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  select * into s from privado.solicitudes_devolucion_parcial_erp where id=p_id;
  if not found then raise exception 'Propuesta no encontrada' using errcode='22023'; end if;
  select numero into v_numero from public.ventas_taller where id=s.venta_id for update;
  select * into d from privado.devoluciones_parciales_erp where id=p_id;
  if found then
    if d.operador_id is distinct from v_actor then
      raise exception 'La devolución ya fue ejecutada por otro operador' using errcode='22023';
    end if;
    return d.id;
  end if;
  if exists(select 1 from privado.devoluciones_parciales_erp where venta_id=s.venta_id) then
    raise exception 'La venta ya tiene una devolución parcial ejecutada' using errcode='22023';
  end if;
  v_ctx:=public.contexto_devolucion_parcial_erp(s.venta_id);
  if v_ctx is distinct from s.contexto then
    raise exception 'La venta cambió: genera una nueva propuesta' using errcode='22023';
  end if;
  if (v_ctx->>'requiere_revision_fiscal')::boolean then
    raise exception 'Requiere nota de crédito parcial antes de ejecutar' using errcode='22023';
  end if;
  v_prop:=s.propuesta;
  if (v_prop->>'total')::bigint<=0 or (v_prop->>'neto_nuevo')::bigint<=0 then
    raise exception 'Usa el flujo de devolución total o una propuesta de importe positivo' using errcode='22023';
  end if;
  v_reembolso:=(v_prop->>'reembolso')::bigint;
  if v_reembolso>0 then
    if exists(select 1 from public.ventas_taller_cobros where venta_id=s.venta_id and medio<>'efectivo') then
      raise exception 'Reembolso no efectivo requiere conciliación por medio de pago' using errcode='22023';
    end if;
    perform privado.bloquear_caja(v_actor);
    select id into v_turno from public.caja_turnos where operador_id=v_actor and cerrada is null;
    if not found then raise exception 'Abre un turno de caja para devolver efectivo' using errcode='22023'; end if;
    v_caja:=public.registrar_movimiento_caja(gen_random_uuid(),v_turno,'retiro',
      round(v_reembolso::numeric/100,2),'Devolución parcial NV-'||v_numero);
  end if;

  insert into privado.devoluciones_parciales_erp(id,venta_id,operador_id,base_cent,igv_cent,reembolso_cent,
    reduccion_deuda_cent,movimiento_caja_id)
    values(p_id,s.venta_id,v_actor,(v_prop->>'base')::bigint,(v_prop->>'igv')::bigint,v_reembolso,
      (v_prop->>'reduccion_deuda')::bigint,v_caja);

  -- Mismo orden de bloqueo que el kardex, y vinculación al movimiento original.
  perform pg_advisory_xact_lock_shared(202611300002);
  for v_partida in select p.value from jsonb_array_elements(v_prop->'partidas') p
    join public.ventas_taller_items i on i.id=(p.value->>'linea_id')::uuid
    order by i.producto_id collate "C",i.almacen collate "C",i.orden loop
    select * into strict v_linea from public.ventas_taller_items where id=(v_partida->>'linea_id')::uuid
      and venta_id=s.venta_id;
    perform 1 from public.productos where legacy_id=v_linea.producto_id for no key update;
    select * into strict v_origen from public.movimientos_stock_erp
      where id=(v_partida->>'origen_id')::uuid and referencia=s.venta_id and tipo='venta'
        and producto_id=v_linea.producto_id and almacen=v_linea.almacen
        and variacion=-v_linea.cantidad for share;
    if v_origen.costo_unitario is null or exists(
      select 1 from public.movimientos_stock_erp m where m.origen_id=v_origen.id and m.tipo='devolucion'
    ) then
      raise exception 'La salida original ya fue revertida o no tiene costo' using errcode='22023';
    end if;
    v_mov:=null;
    if (v_partida->>'devolver_stock')::boolean then
      v_mov:=privado.registrar_movimiento_stock_erp(v_linea.producto_id,v_linea.almacen,
        round((v_partida->>'cantidad')::numeric/1000,3),'devolucion',s.venta_id,null,v_origen.id);
    end if;
    insert into privado.devoluciones_parciales_lineas_erp(devolucion_id,linea_id,cantidad_mil,base_cent,igv_cent,
      origen_id,movimiento_id) values(p_id,v_linea.id,(v_partida->>'cantidad')::bigint,
      (v_partida->>'base')::bigint,(v_partida->>'igv')::bigint,v_origen.id,v_mov);
  end loop;
  if (select count(*) from privado.devoluciones_parciales_lineas_erp where devolucion_id=p_id)
    <>jsonb_array_length(v_prop->'partidas') then
    raise exception 'Detalle incompleto' using errcode='22023';
  end if;

  -- Vincula el retiro a cobros originales. FIFO explícito; no altera el cobro ni lo borra.
  v_pendiente:=v_reembolso;
  for v_cobro in select * from public.ventas_taller_cobros where venta_id=s.venta_id and medio='efectivo'
    order by registrado,id loop
    exit when v_pendiente=0;
    v_asignado:=least(v_pendiente,(v_cobro.importe*100)::bigint);
    insert into privado.devoluciones_parciales_cobros_erp(devolucion_id,cobro_id,importe_cent)
      values(p_id,v_cobro.id,v_asignado);
    v_pendiente:=v_pendiente-v_asignado;
  end loop;
  if v_pendiente<>0 then raise exception 'No se pudo conciliar el reembolso' using errcode='22023'; end if;
  return p_id;
end $$;
-- Intencionalmente NO hay GRANT. Solo pruebas con propietario de BD y futura función autorizada.
revoke all on function privado.ejecutar_devolucion_parcial_erp(uuid) from public,anon,authenticated,service_role;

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
      ('20261207101400','nucleo_devolucion_parcial');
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

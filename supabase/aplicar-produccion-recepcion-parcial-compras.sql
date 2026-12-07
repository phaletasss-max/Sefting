-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207101000_recepcion_parcial_compras.sql … 20261207101000_recepcion_parcial_compras.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.reportes_ventas_mecanicos(text,text)') is not null) then
    raise exception 'Falta una migración anterior (20261207100900_reportes_ventas_mecanicos). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('privado.recepciones_compra_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207101000_recepcion_parcial_compras.sql
-- ---------------------------------------------------------------------

-- PT-08.2: recepciones parciales físicas, transaccionales e idempotentes.
-- La deuda y el documento de compra se reconocen al completar la orden, como antes.
-- No admite facturación, pago o fecha retroactiva por recepción individual.
alter table public.compras_erp add column recepcion_iniciada_en timestamptz;

create table privado.recepciones_compra_erp (
  id uuid primary key,
  compra_id uuid not null references public.compras_erp(id),
  operador_id uuid not null references public.perfiles(id),
  solicitud jsonb not null,
  referencia text,
  vence date,
  registrada timestamptz not null default now(),
  completa boolean not null default false
);
create index recepciones_compra_orden_idx on privado.recepciones_compra_erp(compra_id);
create table privado.recepcion_lineas_erp (
  recepcion_id uuid not null references privado.recepciones_compra_erp(id),
  linea_id uuid not null references public.lineas_compra_erp(id),
  cantidad numeric(8,3) not null check(cantidad>0),
  movimiento_id uuid not null unique references public.movimientos_stock_erp(id),
  primary key(recepcion_id,linea_id)
);
create index recepcion_lineas_orden_idx on privado.recepcion_lineas_erp(linea_id);
alter table privado.recepciones_compra_erp enable row level security;
alter table privado.recepcion_lineas_erp enable row level security;
revoke all on privado.recepciones_compra_erp,privado.recepcion_lineas_erp from public,anon,authenticated,service_role;

create function privado.proteger_compra_parcial() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if old.recepcion_iniciada_en is not null and
    (new.anulada is distinct from old.anulada or new.aprobacion is distinct from old.aprobacion
     or new.recepcion_iniciada_en is distinct from old.recepcion_iniciada_en
     or (old.recibida_en is not null and new.recibida_en is distinct from old.recibida_en)) then
    raise exception 'La orden tiene recepciones parciales: no se puede anular, corregir ni retroceder' using errcode='22023';
  end if;
  return new;
end $$;
create trigger proteger_compra_parcial before update on public.compras_erp
  for each row execute function privado.proteger_compra_parcial();
revoke all on function privado.proteger_compra_parcial() from public,anon,authenticated,service_role;

create or replace function public.recibir_compra_erp(p_compra uuid, p_referencia text, p_vence date) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_linea public.lineas_compra_erp;
  v_referencia text := nullif(upper(btrim(p_referencia)),'');
begin
  perform privado.exigir_permiso('compra.recibir');
  if length(v_referencia) > 100 or (p_vence is not null and not isfinite(p_vence)) then
    raise exception 'Referencia o vencimiento inválido' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recepcion_iniciada_en is not null then
    raise exception 'La orden tiene recepciones parciales: usa el flujo parcial' using errcode = '22023';
  end if;
  if v_compra.anulada is not null then
    raise exception 'La orden está anulada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null then
    if v_compra.referencia_proveedor is distinct from v_referencia or v_compra.vence is distinct from p_vence then
      raise exception 'La orden ya se recibió con otros datos' using errcode = '22023';
    end if;
    return p_compra;
  end if;
  update public.compras_erp set recibida_en = now(), recibida_por = auth.uid(),
    referencia_proveedor = v_referencia, vence = p_vence where id = p_compra;
  for v_linea in select * from public.lineas_compra_erp where compra_id = p_compra order by producto collate "C", almacen collate "C", orden loop
    perform privado.mover_stock_erp(v_linea.producto,v_linea.almacen,v_linea.cantidad,'compra',p_compra);
  end loop;
  return p_compra;
end $$;

create or replace function public.recibir_compra_con_fecha_erp(
  p_compra uuid, p_referencia text, p_vence date, p_fecha date, p_motivo text
) returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_fecha timestamptz;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_cambios integer;
begin
  perform privado.exigir_permiso('compra.recibir');
  if p_fecha is null or not isfinite(p_fecha) or p_fecha >= v_hoy then
    raise exception 'La fecha de recepción debe ser anterior a hoy' using errcode = '22023';
  end if;
  if p_fecha < v_hoy - 366 then
    raise exception 'La fecha de recepción no puede tener más de un año' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe por qué se registra con fecha anterior' using errcode = '22023';
  end if;
  v_fecha := (p_fecha + time '12:00') at time zone 'America/Lima';

  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recepcion_iniciada_en is not null then
    raise exception 'La orden tiene recepciones parciales: usa el flujo parcial' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null and v_compra.recibida_en <> v_fecha then
    raise exception 'La orden ya se recibió' using errcode = '22023';
  end if;
  perform public.recibir_compra_erp(p_compra, p_referencia, p_vence);
  update public.compras_erp set recibida_en = v_fecha where id = p_compra and recibida_en <> v_fecha;
  v_cambios := privado.fechar_movimientos_erp('compra', p_compra, v_fecha, v_motivo);
  return v_cambios;
end $$;

create function public.recibir_compra_parcial_erp(
  p_id uuid,p_compra uuid,p_lineas jsonb,p_referencia text,p_vence date
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  v_actor uuid:=auth.uid();
  v_compra public.compras_erp;
  v_previa privado.recepciones_compra_erp;
  v_referencia text:=nullif(upper(btrim(p_referencia)),'');
  v_item jsonb;
  v_linea public.lineas_compra_erp;
  v_cantidad numeric;
  v_previamente numeric;
  v_mov uuid;
  v_completa boolean;
begin
  perform privado.exigir_permiso('compra.recibir');
  if v_actor is null or p_id is null or p_compra is null or jsonb_typeof(p_lineas) is distinct from 'array'
    or length(v_referencia)>100 or (p_vence is not null and not isfinite(p_vence)) then
    raise exception 'Recepción inválida' using errcode='22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 20 then
    raise exception 'Selecciona entre 1 y 20 líneas' using errcode='22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('recepcion-compra:'||p_id::text,0));
  select * into v_compra from public.compras_erp where id=p_compra for update;
  if not found then raise exception 'Orden no encontrada' using errcode='22023'; end if;
  select * into v_previa from privado.recepciones_compra_erp where id=p_id;
  if found then
    if v_previa.compra_id is distinct from p_compra or v_previa.operador_id is distinct from v_actor
      or v_previa.solicitud is distinct from p_lineas or v_previa.referencia is distinct from v_referencia
      or v_previa.vence is distinct from p_vence then
      raise exception 'La solicitud ya corresponde a otra recepción' using errcode='22023';
    end if;
    return jsonb_build_object('id',p_id,'completa',v_previa.completa);
  end if;
  if v_compra.anulada is not null or v_compra.recibida_en is not null or v_compra.aprobacion<>'aprobada' then
    raise exception 'La orden debe estar aprobada y pendiente de recepción' using errcode='22023';
  end if;
  for v_item in select value from jsonb_array_elements(p_lineas) loop
    if jsonb_typeof(v_item) is distinct from 'object'
      or coalesce(v_item->>'linea','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(v_item->>'cantidad','') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or (v_item->>'cantidad')::numeric<=0 then
      raise exception 'Línea o cantidad inválida' using errcode='22023';
    end if;
  end loop;
  if (select count(distinct (e->>'linea')::uuid) from jsonb_array_elements(p_lineas) e)<>jsonb_array_length(p_lineas) then
    raise exception 'No repitas líneas' using errcode='22023';
  end if;
  if (select count(*) from public.lineas_compra_erp l
      join jsonb_array_elements(p_lineas) e on l.id=(e->>'linea')::uuid
      where l.compra_id=p_compra)<>jsonb_array_length(p_lineas) then
    raise exception 'La línea no pertenece a la orden' using errcode='22023';
  end if;
  insert into privado.recepciones_compra_erp(id,compra_id,operador_id,solicitud,referencia,vence)
    values(p_id,p_compra,v_actor,p_lineas,v_referencia,p_vence);
  for v_linea in select l.* from public.lineas_compra_erp l
    join jsonb_array_elements(p_lineas) e on l.id=(e->>'linea')::uuid
    where l.compra_id=p_compra order by l.producto collate "C",l.almacen collate "C",l.orden loop
    select (e->>'cantidad')::numeric into v_cantidad from jsonb_array_elements(p_lineas) e where (e->>'linea')::uuid=v_linea.id;
    select coalesce(sum(r.cantidad),0) into v_previamente from privado.recepcion_lineas_erp r where r.linea_id=v_linea.id;
    if v_cantidad>v_linea.cantidad-v_previamente then
      raise exception 'La cantidad supera lo pendiente de la línea %',v_linea.orden using errcode='22023';
    end if;
    v_mov:=privado.mover_stock_erp(v_linea.producto,v_linea.almacen,v_cantidad,'compra',p_compra);
    insert into privado.recepcion_lineas_erp(recepcion_id,linea_id,cantidad,movimiento_id)
      values(p_id,v_linea.id,v_cantidad,v_mov);
  end loop;
  select not exists (
    select 1 from public.lineas_compra_erp l where l.compra_id=p_compra
      and l.cantidad<>coalesce((select sum(r.cantidad) from privado.recepcion_lineas_erp r where r.linea_id=l.id),0)
  ) into v_completa;
  update privado.recepciones_compra_erp set completa=v_completa where id=p_id;
  update public.compras_erp set recepcion_iniciada_en=coalesce(recepcion_iniciada_en,now()),
    recibida_en=case when v_completa then now() else null end,
    recibida_por=case when v_completa then v_actor else null end,
    referencia_proveedor=case when v_completa then v_referencia else referencia_proveedor end,
    vence=case when v_completa then p_vence else vence end
    where id=p_compra;
  return jsonb_build_object('id',p_id,'completa',v_completa);
end $$;

-- Consulta sin costos, accesible solo con permiso de recepción.
create function public.pendientes_compra_parcial_erp(p_compra uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_compra public.compras_erp;
begin
  perform privado.exigir_permiso('compra.recibir');
  select * into v_compra from public.compras_erp where id=p_compra;
  if not found or v_compra.aprobacion<>'aprobada' or v_compra.anulada is not null then
    raise exception 'Orden no disponible para recepción' using errcode='22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id',l.id,'nombre',l.producto_nombre,'almacen',l.almacen,
      'pedida',l.cantidad,'recibida',x.recibida,'pendiente',l.cantidad-x.recibida) order by l.orden)
    from public.lineas_compra_erp l
    cross join lateral (select case when v_compra.recibida_en is not null then l.cantidad
      else coalesce((select sum(r.cantidad) from privado.recepcion_lineas_erp r where r.linea_id=l.id),0) end as recibida) x
    where l.compra_id=p_compra
  ),'[]'::jsonb);
end $$;
revoke all on function public.recibir_compra_parcial_erp(uuid,uuid,jsonb,text,date),
 public.pendientes_compra_parcial_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.recibir_compra_parcial_erp(uuid,uuid,jsonb,text,date),
 public.pendientes_compra_parcial_erp(uuid) to authenticated;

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
      ('20261207101000','recepcion_parcial_compras');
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

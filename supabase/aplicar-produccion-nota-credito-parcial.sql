-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261218130000_nota_credito_parcial.sql … 20261218130000_nota_credito_parcial.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.bajas_pendientes_servicio(text)') is not null) then
    raise exception 'Falta una migración anterior (20261218120000_bajas_pendientes_servicio). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.notas_credito_parciales_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261218130000_nota_credito_parcial.sql
-- ---------------------------------------------------------------------

-- PT-09.3: nota de crédito parcial. Una devolución parcial de una venta con boleta o factura
-- aceptada se ejecuta solo después de que SUNAT acepta una NC parcial (tipo 07, devolución por
-- ítem) por exactamente lo que devuelve la propuesta: mismas líneas, cantidades e importes.
-- · La NC se reserva sobre la propuesta (privado.solicitudes_devolucion_parcial_erp) vigente y
--   no ejecutada; usa la serie de notas y su correlativo, compartido con las NC totales.
-- · Una NC parcial en curso por venta; NC total y comunicación de baja quedan excluidas mientras
--   haya NC parciales vigentes.
-- · La ejecución de la devolución exige la NC parcial aceptada de esa misma propuesta.
-- · Solo el servidor, con la clave de servicio, registra la respuesta del proveedor.

create table public.notas_credito_parciales_erp (
  id uuid primary key default gen_random_uuid(),
  solicitud_id uuid not null references privado.solicitudes_devolucion_parcial_erp(id),
  venta_id uuid not null references public.ventas_taller(id),
  cpe_id uuid not null,
  ambiente text not null check (ambiente in ('pruebas','produccion')),
  tipo_afectado text not null check (tipo_afectado in ('boleta','factura')),
  serie text not null check (serie ~ '^[BF][A-Z0-9]{3}$'),
  numero integer not null check (numero between 1 and 99999999),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  base numeric(12,2) not null check (base >= 0),
  igv numeric(12,2) not null check (igv >= 0),
  total numeric(12,2) not null check (total > 0 and total = base + igv),
  partidas jsonb not null check (jsonb_typeof(partidas) = 'array' and jsonb_array_length(partidas) between 1 and 100),
  estado text not null default 'preparado'
    check (estado in ('preparado','enviando','pendiente','incierto','aceptado','rechazado')),
  fecha_emision date not null,
  creado_por uuid not null references public.perfiles(id),
  creada timestamptz not null default now(),
  actualizada timestamptz not null default now(),
  codigo text check (length(codigo) <= 24),
  mensaje text check (length(mensaje) <= 500),
  hash text check (length(hash) <= 200),
  pdf text check (length(pdf) <= 2048),
  xml text check (length(xml) <= 2048),
  cdr text check (length(cdr) <= 2048),
  proveedor text check (proveedor in ('simulado','pse')),
  foreign key (cpe_id, venta_id) references public.cpe_ventas_erp(id, venta_id),
  foreign key (ambiente, serie) references public.series_cpe_erp(ambiente, serie),
  unique (ambiente, serie, numero),
  check ((tipo_afectado = 'factura' and serie like 'F%') or (tipo_afectado = 'boleta' and serie like 'B%'))
);
create unique index notas_credito_parciales_erp_vigente on public.notas_credito_parciales_erp(solicitud_id)
  where estado <> 'rechazado';
alter table public.notas_credito_parciales_erp enable row level security;
revoke all on public.notas_credito_parciales_erp from public, anon, authenticated, service_role;
grant select on public.notas_credito_parciales_erp to authenticated;
create policy leer_notas_credito_parciales on public.notas_credito_parciales_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_notas_credito_parciales after insert or update on public.notas_credito_parciales_erp
  for each row execute function privado.registrar_auditoria();

create function public.preparar_nota_credito_parcial(
  p_solicitud uuid, p_ambiente text, p_serie text, p_primer_numero integer, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  s privado.solicitudes_devolucion_parcial_erp;
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_existente public.notas_credito_parciales_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_serie text := upper(btrim(coalesce(p_serie, '')));
  v_numero int;
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 or v_serie !~ '^[BF][A-Z0-9]{3}$'
    or p_primer_numero is null or p_primer_numero not between 1 and 99999999 then
    raise exception 'Revisa el motivo y la serie de la nota' using errcode = '22023';
  end if;
  select * into s from privado.solicitudes_devolucion_parcial_erp where id = p_solicitud;
  if not found then raise exception 'Propuesta no encontrada' using errcode = '22023'; end if;
  select * into strict v_venta from public.ventas_taller where id = s.venta_id for update;
  select * into v_existente from public.notas_credito_parciales_erp
    where solicitud_id = p_solicitud and estado <> 'rechazado';
  if found then
    if v_existente.serie = v_serie and v_existente.motivo = v_motivo then return v_existente.id; end if;
    raise exception 'La propuesta ya tiene una nota de crédito parcial' using errcode = '22023';
  end if;
  if exists (select 1 from privado.devoluciones_parciales_erp where id = p_solicitud) then
    raise exception 'La devolución ya fue ejecutada' using errcode = '22023';
  end if;
  if not coalesce((s.propuesta->>'requiere_revision_fiscal')::boolean, false) then
    raise exception 'Esta devolución no requiere nota de crédito' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta ya está anulada' using errcode = '22023';
  end if;
  if public.contexto_devolucion_parcial_erp(s.venta_id) is distinct from s.contexto then
    raise exception 'La venta cambió: genera una nueva propuesta' using errcode = '22023';
  end if;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = s.venta_id;
  if not found or v_cpe.estado <> 'aceptado' then
    raise exception 'La nota de crédito requiere un comprobante aceptado por SUNAT' using errcode = '22023';
  end if;
  if v_cpe.ambiente <> p_ambiente then
    raise exception 'El comprobante se emitió en otro ambiente' using errcode = '22023';
  end if;
  if left(v_serie, 1) <> left(v_cpe.serie, 1) then
    raise exception 'La serie de la nota debe empezar con la misma letra que el comprobante' using errcode = '22023';
  end if;
  if exists (select 1 from public.cpe_ventas_erp where ambiente = p_ambiente and serie = v_serie) then
    raise exception 'La nota de crédito necesita una serie propia, distinta de la de boletas y facturas' using errcode = '22023';
  end if;
  if exists (select 1 from public.notas_credito_erp n where n.venta_id = s.venta_id and n.estado <> 'rechazado') then
    raise exception 'La venta tiene una nota de crédito total' using errcode = '22023';
  end if;
  if exists (select 1 from public.bajas_cpe_erp b where b.venta_id = s.venta_id and b.estado <> 'rechazado') then
    raise exception 'El comprobante tiene una comunicación de baja' using errcode = '22023';
  end if;
  if exists (select 1 from public.notas_credito_parciales_erp n
      where n.venta_id = s.venta_id and n.estado <> 'rechazado'
        and not exists (select 1 from privado.devoluciones_parciales_erp d where d.id = n.solicitud_id)) then
    raise exception 'Hay otra nota de crédito parcial en curso en esta venta: termina esa devolución primero' using errcode = '22023';
  end if;
  insert into public.series_cpe_erp (ambiente, serie, siguiente)
  values (p_ambiente, v_serie, p_primer_numero) on conflict do nothing;
  update public.series_cpe_erp set siguiente = siguiente + 1
  where ambiente = p_ambiente and serie = v_serie and siguiente <= 99999999
  returning siguiente - 1 into strict v_numero;
  insert into public.notas_credito_parciales_erp
    (solicitud_id, venta_id, cpe_id, ambiente, tipo_afectado, serie, numero, motivo, base, igv, total,
     partidas, fecha_emision, creado_por)
  values
    (p_solicitud, s.venta_id, v_cpe.id, p_ambiente, v_cpe.tipo, v_serie, v_numero, v_motivo,
     (s.propuesta->>'base')::numeric / 100, (s.propuesta->>'igv')::numeric / 100,
     (s.propuesta->>'total')::numeric / 100,
     (select jsonb_agg(jsonb_build_object('linea_id', p->>'linea_id', 'cantidad', (p->>'cantidad')::bigint,
        'base', (p->>'base')::bigint, 'igv', (p->>'igv')::bigint, 'total', (p->>'total')::bigint))
      from jsonb_array_elements(s.propuesta->'partidas') p),
     (now() at time zone 'America/Lima')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Lo que necesita el servidor para armar el documento: la nota, el comprobante afectado, el
-- ajuste en céntimos, las líneas de la venta en el orden del documento y lo ya acreditado.
create function public.datos_nota_credito_parcial_erp(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  n public.notas_credito_parciales_erp;
  c public.cpe_ventas_erp;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into n from public.notas_credito_parciales_erp where id = p_id;
  if not found then return null; end if;
  select * into strict c from public.cpe_ventas_erp where id = n.cpe_id;
  return jsonb_build_object(
    'venta', n.venta_id,
    'solicitud', n.solicitud_id,
    'nota', jsonb_build_object('id', n.id, 'tipo', 'nota_credito', 'serie', n.serie, 'numero', n.numero,
      'fecha_emision', n.fecha_emision, 'estado', n.estado, 'ambiente', n.ambiente, 'motivo', n.motivo),
    'afectado', jsonb_build_object('id', c.id, 'tipo', c.tipo, 'serie', c.serie, 'numero', c.numero,
      'fecha_emision', c.fecha_emision),
    'ajuste', jsonb_build_object('base', round(n.base * 100)::bigint, 'igv', round(n.igv * 100)::bigint,
      'total', round(n.total * 100)::bigint, 'partidas', n.partidas),
    'ids', coalesce((select jsonb_agg(i.id order by i.orden) from public.ventas_taller_items i
      where i.venta_id = n.venta_id), '[]'::jsonb),
    'acumulados', coalesce((
      select jsonb_agg(jsonb_build_object('linea_id', x.linea_id, 'cantidad', x.cantidad, 'base', x.base,
        'igv', x.igv, 'total', x.total))
      from (
        select p->>'linea_id' linea_id, sum((p->>'cantidad')::bigint) cantidad, sum((p->>'base')::bigint) base,
          sum((p->>'igv')::bigint) igv, sum((p->>'total')::bigint) total
        from public.notas_credito_parciales_erp a, jsonb_array_elements(a.partidas) p
        where a.venta_id = n.venta_id and a.id <> n.id and a.estado = 'aceptado'
        group by p->>'linea_id'
      ) x), '[]'::jsonb));
end $$;

create function public.iniciar_envio_nota_credito_parcial(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.notas_credito_parciales_erp set estado = 'enviando', actualizada = now()
  where id = p_id and estado = 'preparado' and fecha_emision = (now() at time zone 'America/Lima')::date;
  return found;
end $$;

create function public.registrar_respuesta_nota_credito_parcial(
  p_id uuid, p_estado text, p_codigo text, p_mensaje text, p_hash text,
  p_pdf text, p_xml text, p_cdr text, p_proveedor text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_nota public.notas_credito_parciales_erp;
begin
  if coalesce(p_estado, '') not in ('pendiente', 'incierto', 'aceptado', 'rechazado')
     or (p_estado = 'aceptado' and p_codigo is distinct from '0')
     or coalesce(p_proveedor, '') not in ('simulado', 'pse') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  select * into v_nota from public.notas_credito_parciales_erp where id = p_id for update;
  if not found or v_nota.estado not in ('enviando', 'pendiente', 'incierto') then
    return false;
  end if;
  if p_proveedor = 'simulado' and v_nota.ambiente <> 'pruebas' then
    raise exception 'El modo simulado solo opera en el ambiente de pruebas' using errcode = '22023';
  end if;
  update public.notas_credito_parciales_erp set
    estado = p_estado,
    codigo = left(p_codigo, 24),
    mensaje = left(nullif(btrim(p_mensaje), ''), 500),
    hash = case when p_estado = 'aceptado' then left(p_hash, 200) end,
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    proveedor = p_proveedor,
    actualizada = now()
  where id = p_id;
  return true;
end $$;

revoke all on function public.preparar_nota_credito_parcial(uuid, text, text, integer, text),
  public.datos_nota_credito_parcial_erp(uuid),
  public.iniciar_envio_nota_credito_parcial(uuid),
  public.registrar_respuesta_nota_credito_parcial(uuid, text, text, text, text, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.preparar_nota_credito_parcial(uuid, text, text, integer, text),
  public.datos_nota_credito_parcial_erp(uuid),
  public.iniciar_envio_nota_credito_parcial(uuid) to authenticated;
grant execute on function public.registrar_respuesta_nota_credito_parcial(uuid, text, text, text, text, text, text, text, text)
  to service_role;

-- Con notas parciales vigentes, el comprobante ya no se corrige con NC total ni con baja.
create function privado.impedir_total_con_parcial() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.notas_credito_parciales_erp n where n.venta_id = new.venta_id and n.estado <> 'rechazado') then
    raise exception 'La venta tiene notas de crédito parciales: corrige el saldo con otra devolución parcial' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.impedir_total_con_parcial() from public, anon, authenticated, service_role;
create trigger impedir_total_con_parcial before insert on public.notas_credito_erp
  for each row execute function privado.impedir_total_con_parcial();
create trigger impedir_baja_con_parcial before insert on public.bajas_cpe_erp
  for each row execute function privado.impedir_total_con_parcial();

-- La devolución de una venta con comprobante se ejecuta con su NC parcial aceptada
-- (misma función de 20261211180000; solo cambia la condición fiscal).
create or replace function privado.ejecutar_devolucion_parcial_erp(p_id uuid,p_operacion text)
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
  v_banco jsonb;
  v_mov_banco uuid;
  v_ingreso_banco uuid;
  v_operacion text:=nullif(upper(btrim(coalesce(p_operacion,''))),'');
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
    if (d.movimiento_banco_id is null and v_operacion is not null) or
       (d.movimiento_banco_id is not null and v_operacion is distinct from (select operacion from public.movimientos_bancarios where id=d.movimiento_banco_id)) then
      raise exception 'La devolución ya fue registrada con otra referencia' using errcode='22023';
    end if;
    return d.id;
  end if;
  v_ctx:=public.contexto_devolucion_parcial_erp(s.venta_id);
  if v_ctx is distinct from s.contexto then
    raise exception 'La venta cambió: genera una nueva propuesta' using errcode='22023';
  end if;
  if (v_ctx->>'requiere_revision_fiscal')::boolean and not exists (
    select 1 from public.notas_credito_parciales_erp n where n.solicitud_id=p_id and n.estado='aceptado') then
    raise exception 'Requiere nota de crédito parcial aceptada antes de ejecutar' using errcode='22023';
  end if;
  if coalesce((v_ctx->>'taller')::boolean,false) then
    perform 1 from privado.control_devoluciones_parciales_erp where unico and taller_habilitado for share;
    if not found then raise exception 'Devolución del taller deshabilitada hasta aprobación contable' using errcode='22023'; end if;
  end if;
  v_prop:=s.propuesta;
  if (v_prop->>'total')::bigint<=0 or (v_prop->>'neto_nuevo')::bigint<0
     or ((v_prop->>'neto_nuevo')::bigint=0 and (
       not exists(select 1 from privado.devoluciones_parciales_erp where venta_id=s.venta_id)
       or exists(select 1 from jsonb_array_elements(v_ctx->'lineas') l
         where (l->>'cantidad')::bigint-(l->>'devuelta')::bigint <>
           coalesce((select (p->>'cantidad')::bigint from jsonb_array_elements(v_prop->'partidas') p
             where p->>'linea_id'=l->>'id'),0))
     )) then
    raise exception 'Usa el flujo de devolución total o una propuesta de importe positivo' using errcode='22023';
  end if;
  v_reembolso:=(v_prop->>'reembolso')::bigint;
  if v_operacion is not null then
    if v_operacion !~ '^[A-Z0-9][A-Z0-9-]{2,79}$' then raise exception 'Referencia bancaria inválida' using errcode='22023'; end if;
    perform 1 from privado.control_devoluciones_parciales_erp where unico and banco_habilitado for share;
    if not found then raise exception 'Reembolso bancario deshabilitado hasta aprobación contable' using errcode='22023'; end if;
    v_banco:=privado.origen_reembolso_parcial_banco(s.venta_id,v_reembolso);
    if v_banco is null then raise exception 'Reembolso no efectivo requiere conciliación por medio de pago' using errcode='22023'; end if;
    perform privado.bloquear_cuenta_bancaria((v_banco->>'cuenta')::uuid);
    perform 1 from public.cuentas_bancarias where id=(v_banco->>'cuenta')::uuid for share;
    perform 1 from public.movimientos_bancarios where id=(v_banco->>'ingreso')::uuid for update;
    if privado.origen_reembolso_parcial_banco(s.venta_id,v_reembolso) is distinct from v_banco then
      raise exception 'Cambió la conciliación del cobro original' using errcode='22023';
    end if;
    if exists(select 1 from public.movimientos_bancarios where cuenta_id=(v_banco->>'cuenta')::uuid
       and upper(btrim(operacion))=v_operacion) then
      raise exception 'La referencia bancaria ya está registrada; concilia antes de continuar' using errcode='22023';
    end if;
    v_ingreso_banco:=(v_banco->>'ingreso')::uuid;
    v_mov_banco:=privado.insertar_movimiento_bancario(gen_random_uuid(),(v_banco->>'cuenta')::uuid,
      privado.hoy_lima(),'egreso',round(v_reembolso::numeric/100,2),'Reembolso parcial NV-'||v_numero,
      v_operacion,null,null,null,null,null);
  elsif v_reembolso>0 then
    if exists(select 1 from public.ventas_taller_cobros where venta_id=s.venta_id and medio<>'efectivo') then
      raise exception 'Reembolso no efectivo requiere conciliación por medio de pago' using errcode='22023';
    end if;
    perform privado.bloquear_caja(v_actor);
    select id into v_turno from public.caja_turnos where operador_id=v_actor and cerrada is null;
    if not found then raise exception 'Abre un turno de caja para devolver efectivo' using errcode='22023'; end if;
    v_caja:=public.registrar_movimiento_caja(gen_random_uuid(),v_turno,'retiro',
      round(v_reembolso::numeric/100,2),'Devolución parcial NV-'||v_numero);
  end if;

  perform pg_advisory_xact_lock_shared(202611300002);
  if coalesce((v_ctx->>'taller')::boolean,false) then
    perform 1 from public.productos p where p.legacy_id in (select l->>'producto' from jsonb_array_elements(v_ctx->'lineas') l)
      order by p.legacy_id collate "C" for no key update;
    if public.contexto_devolucion_parcial_erp(s.venta_id) is distinct from v_ctx then
      raise exception 'El origen físico cambió; genera otra propuesta' using errcode='22023';
    end if;
  end if;

  insert into privado.devoluciones_parciales_erp(id,venta_id,operador_id,base_cent,igv_cent,reembolso_cent,
    reduccion_deuda_cent,movimiento_caja_id,movimiento_banco_id,ingreso_banco_id)
    values(p_id,s.venta_id,v_actor,(v_prop->>'base')::bigint,(v_prop->>'igv')::bigint,v_reembolso,
      (v_prop->>'reduccion_deuda')::bigint,v_caja,v_mov_banco,v_ingreso_banco);

  -- Mismo orden de bloqueo que el kardex, y vinculación al movimiento original.
  perform pg_advisory_xact_lock_shared(202611300002);
  for v_partida in select p.value from jsonb_array_elements(v_prop->'partidas') p
    join public.ventas_taller_items i on i.id=(p.value->>'linea_id')::uuid
    order by i.producto_id collate "C",i.almacen collate "C",i.orden loop
    select * into strict v_linea from public.ventas_taller_items where id=(v_partida->>'linea_id')::uuid
      and venta_id=s.venta_id;
    if coalesce((v_ctx->>'taller')::boolean,false) then
      v_mov:=null; v_origen:=null;
      if v_linea.tipo='servicio' then
        if (v_partida->>'devolver_stock')::boolean or v_partida->>'origen_id' is not null then
          raise exception 'Un servicio no repone stock' using errcode='22023';
        end if;
      else
        if not exists(select 1 from jsonb_array_elements(v_ctx->'lineas') l
          cross join lateral jsonb_array_elements(l->'origenes') o
          where l->>'id'=v_linea.id::text and o->>'id'=v_partida->>'origen_id'
            and (o->>'disponible')::bigint>=(v_partida->>'cantidad')::bigint) then
          raise exception 'Origen ajeno o cantidad superior a su disponibilidad' using errcode='22023';
        end if;
        select * into strict v_origen from public.movimientos_stock_erp where id=(v_partida->>'origen_id')::uuid
          and referencia=(v_ctx->>'orden')::uuid and tipo='consumo' and variacion<0;
        perform 1 from public.productos where legacy_id=v_origen.producto_id for no key update;
        select * into strict v_origen from public.movimientos_stock_erp where id=v_origen.id for share;
        if v_origen.costo_unitario is null or exists(select 1 from public.movimientos_stock_erp m where m.origen_id=v_origen.id and m.tipo='devolucion'
          and not exists(select 1 from privado.devoluciones_parciales_lineas_erp dl
            join privado.devoluciones_parciales_erp dv on dv.id=dl.devolucion_id
            where dl.movimiento_id=m.id and dl.origen_id=v_origen.id and dl.linea_id=v_linea.id
              and dv.venta_id=s.venta_id and m.referencia=s.venta_id
              and m.variacion=dl.cantidad_mil::numeric/1000))
          or (v_partida->>'cantidad')::bigint+coalesce((select sum(dl.cantidad_mil)
            from privado.devoluciones_parciales_lineas_erp dl where dl.linea_id=v_linea.id),0)>v_linea.cantidad*1000 then
          raise exception 'Origen del taller ya revertido o sin costo' using errcode='22023';
        end if;
        if (v_partida->>'devolver_stock')::boolean then
          v_mov:=privado.registrar_movimiento_stock_erp(v_origen.producto_id,v_origen.almacen,
            round((v_partida->>'cantidad')::numeric/1000,3),'devolucion',s.venta_id,null,v_origen.id);
          -- Un retorno redondeado no puede recuperar más valor que el costo neto original.
          if (select coalesce(sum(m.costo_total),0) from public.movimientos_stock_erp m
            where m.origen_id=v_origen.id and m.tipo='devolucion') >
            v_origen.costo_total-(select coalesce(sum(m.costo_total),0) from public.movimientos_stock_erp m
              where m.origen_id=v_origen.id and m.tipo='consumo' and m.variacion>0) then
            raise exception 'El costo recuperado excede el costo neto del consumo; requiere conciliación' using errcode='22023';
          end if;
        end if;
      end if;
    else
    perform 1 from public.productos where legacy_id=v_linea.producto_id for no key update;
    select * into strict v_origen from public.movimientos_stock_erp
      where id=(v_partida->>'origen_id')::uuid and referencia=s.venta_id and tipo='venta'
        and producto_id=v_linea.producto_id and almacen=v_linea.almacen
        and variacion=-v_linea.cantidad for share;
    if v_origen.costo_unitario is null or exists(
      select 1 from public.movimientos_stock_erp m where m.origen_id=v_origen.id and m.tipo='devolucion'
      and not exists(select 1 from privado.devoluciones_parciales_lineas_erp dl where dl.movimiento_id=m.id)
    ) or (v_partida->>'cantidad')::bigint + coalesce((select sum(dl.cantidad_mil)
        from privado.devoluciones_parciales_lineas_erp dl where dl.linea_id=v_linea.id),0)>v_linea.cantidad*1000 then
      raise exception 'La salida original ya fue revertida o no tiene costo' using errcode='22023';
    end if;
    v_mov:=null;
    if (v_partida->>'devolver_stock')::boolean then
      v_mov:=privado.registrar_movimiento_stock_erp(v_linea.producto_id,v_linea.almacen,
        round((v_partida->>'cantidad')::numeric/1000,3),'devolucion',s.venta_id,null,v_origen.id);
    end if;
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
  for v_cobro in select * from public.ventas_taller_cobros where venta_id=s.venta_id
    and ((v_banco is null and medio='efectivo') or (v_banco is not null and id=(v_banco->>'cobro')::uuid))
    order by registrado,id loop
    exit when v_pendiente=0;
    v_asignado:=least(v_pendiente,(v_cobro.importe*100)::bigint-coalesce((select sum(dc.importe_cent) from privado.devoluciones_parciales_cobros_erp dc where dc.cobro_id=v_cobro.id),0));
    if v_asignado<=0 then continue; end if;
    insert into privado.devoluciones_parciales_cobros_erp(devolucion_id,cobro_id,importe_cent)
      values(p_id,v_cobro.id,v_asignado);
    v_pendiente:=v_pendiente-v_asignado;
  end loop;
  if v_pendiente<>0 then raise exception 'No se pudo conciliar el reembolso' using errcode='22023'; end if;
  return p_id;
end $$;


revoke all on function privado.ejecutar_devolucion_parcial_erp(uuid,text) from public,anon,authenticated,service_role;

-- El listado de propuestas muestra la NC parcial de cada una y su bloqueo actualizado.
create or replace function public.solicitudes_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_ctx jsonb;
  v_error text;
  v_no_efectivo boolean;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  begin
    v_ctx:=public.contexto_devolucion_parcial_erp(p_venta);
  exception when sqlstate '22023' then
    v_error:=sqlerrm;
  end;
  select exists(select 1 from public.ventas_taller_cobros c
    where c.venta_id=p_venta and c.medio<>'efectivo') into v_no_efectivo;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'propuesta',s.propuesta,'motivo',s.motivo,'registrada',s.registrada,
      'ejecutada',d.registrada,
      'banco',case when d.id is null and v_error is null and v_ctx=s.contexto and v_no_efectivo then privado.origen_reembolso_parcial_banco(p_venta,(s.propuesta->>'reembolso')::bigint) end,
      'nota_parcial',(select jsonb_build_object('id',n.id,'serie',n.serie,'numero',n.numero,'estado',n.estado,
        'mensaje',n.mensaje,'motivo',n.motivo,'total',n.total,'pdf',n.pdf)
        from public.notas_credito_parciales_erp n where n.solicitud_id=s.id order by n.creada desc,n.id limit 1),
      'otra_ejecutada',exists(select 1 from privado.devoluciones_parciales_erp x
        where x.venta_id=s.venta_id and x.id<>s.id and x.registrada>=s.registrada),
      'motivo_bloqueo',case
        when d.id is not null then null
        when v_error is not null then v_error
        when v_ctx is distinct from s.contexto then 'La venta cambió: genera una nueva propuesta'
        when (v_ctx->>'requiere_revision_fiscal')::boolean and not exists (select 1 from public.notas_credito_parciales_erp n
          where n.solicitud_id=s.id and n.estado='aceptado') then 'Requiere nota de crédito parcial aceptada antes de ejecutar'
        when (s.propuesta->>'reembolso')::bigint>0 and v_no_efectivo and privado.origen_reembolso_parcial_banco(p_venta,(s.propuesta->>'reembolso')::bigint) is null then 'Reembolso no efectivo requiere conciliación por medio de pago'
        else null end
      ) order by s.registrada desc,s.id)
    from (select * from privado.solicitudes_devolucion_parcial_erp
      where venta_id=p_venta order by registrada desc,id limit 100) s
    left join privado.devoluciones_parciales_erp d on d.id=s.id
  ),'[]'::jsonb);
end $$;
revoke all on function public.solicitudes_devolucion_parcial_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.solicitudes_devolucion_parcial_erp(uuid) to authenticated;

-- PT-14.4: la consulta automática del servidor también sigue las NC parciales pendientes.
create function public.notas_parciales_pendientes_servicio(p_ambiente text)
returns table(id uuid, tipo text, serie text, numero integer, fecha_emision date, actualizada timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, 'nota_credito'::text, n.serie, n.numero, n.fecha_emision, n.actualizada
  from public.notas_credito_parciales_erp n
  where p_ambiente in ('pruebas','produccion') and n.ambiente = p_ambiente and n.proveedor = 'pse'
    and n.estado in ('enviando','pendiente','incierto')
    and n.actualizada <= now() - interval '5 minutes'
  order by n.actualizada, n.id
  limit 3;
$$;
revoke all on function public.notas_parciales_pendientes_servicio(text) from public, anon, authenticated, service_role;
grant execute on function public.notas_parciales_pendientes_servicio(text) to service_role;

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
      ('20261218130000','nota_credito_parcial');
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

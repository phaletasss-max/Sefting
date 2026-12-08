-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207103800_condicion_pago_venta.sql … 20261207103800_condicion_pago_venta.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.registrar_fotos_avance_erp(uuid, uuid, jsonb, timestamptz)') is not null) then
    raise exception 'Falta una migración anterior (20261207103700_fotos_avance_mecanico). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.definir_condicion_pago_venta(uuid, text, date)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207103800_condicion_pago_venta.sql
-- ---------------------------------------------------------------------

-- PT-09.4: condición de pago de la venta, al contado o al crédito con fecha de pago.
--
-- El negocio vende al contado. El crédito queda disponible por si se necesita: solo lo fija
-- administración, antes de reservar el comprobante, y queda en la auditoría.
--   · Contado (por defecto): la boleta o factura se reserva con la venta pagada por completo.
--   · Crédito: solo con factura (la boleta electrónica no lleva cuotas). Se reserva con saldo
--     pendiente; el saldo va en una cuota con la fecha de pago indicada.
-- Entregar el vehículo con saldo sigue necesitando la autorización de saldo (PT-20).

alter table public.ventas_taller
  add column forma_pago text not null default 'contado',
  add column credito_vence date,
  add constraint ventas_taller_forma_pago check (forma_pago in ('contado', 'credito')),
  add constraint ventas_taller_credito_vence check ((forma_pago = 'credito') = (credito_vence is not null));

create trigger auditoria_ventas_taller_condicion_pago after update of forma_pago, credito_vence
  on public.ventas_taller for each row execute function privado.registrar_auditoria();

-- ---------------------------------------------------------------- Fijar la condición
create function public.definir_condicion_pago_venta(p_venta uuid, p_forma text, p_vence date)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_cobrado numeric;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_forma is null or p_forma not in ('contado', 'credito') then
    raise exception 'Elige contado o crédito' using errcode = '22023';
  end if;
  if p_forma = 'contado' and p_vence is not null then
    raise exception 'La venta al contado no lleva fecha de pago' using errcode = '22023';
  end if;
  if p_forma = 'credito' and (p_vence is null or p_vence <= v_hoy or p_vence > v_hoy + 365) then
    raise exception 'Indica la fecha de pago del crédito, desde mañana y hasta un año' using errcode = '22023';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found then
    raise exception 'Venta no encontrada' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.cpe_ventas_erp c where c.venta_id = p_venta) then
    raise exception 'La venta ya tiene comprobante reservado; su condición de pago quedó fijada en él'
      using errcode = '22023';
  end if;
  v_cobrado := coalesce((select sum(c.importe) from public.ventas_taller_cobros c where c.venta_id = p_venta), 0);
  if p_forma = 'credito' and v_cobrado >= v_venta.total then
    raise exception 'La venta ya está pagada; queda al contado' using errcode = '22023';
  end if;
  if v_venta.forma_pago = p_forma and v_venta.credito_vence is not distinct from p_vence then
    return;
  end if;
  update public.ventas_taller set forma_pago = p_forma, credito_vence = p_vence where id = p_venta;
end $$;

revoke all on function public.definir_condicion_pago_venta(uuid, text, date)
  from public, anon, authenticated, service_role;
grant execute on function public.definir_condicion_pago_venta(uuid, text, date) to authenticated;

-- ---------------------------------------------------------------- Reserva del comprobante
-- Igual que en 20261203001400_cpe_ventas, salvo la condición: al contado exige el pago
-- completo; al crédito, factura con saldo pendiente.
create or replace function public.preparar_cpe_venta(
  p_venta uuid, p_ambiente text, p_tipo text, p_serie text, p_primer_numero integer,
  p_receptor text, p_documento text, p_direccion text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_existente public.cpe_ventas_erp;
  v_numero int;
  v_id uuid;
  v_cobrado numeric;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  v_cobrado := coalesce((select sum(importe) from public.ventas_taller_cobros where venta_id = p_venta), 0);
  if v_venta.anulada is not null then
    raise exception 'La venta debe estar vigente y pagada por completo' using errcode = '22023';
  end if;
  if v_venta.forma_pago = 'credito' then
    if p_tipo is distinct from 'factura' then
      raise exception 'La venta es al crédito: emite factura, o cámbiala a contado' using errcode = '22023';
    end if;
    if v_cobrado >= v_venta.total then
      raise exception 'La venta ya está pagada: cámbiala a contado antes de emitir' using errcode = '22023';
    end if;
  elsif v_cobrado <> v_venta.total then
    raise exception 'La venta debe estar vigente y pagada por completo' using errcode = '22023';
  end if;
  select * into v_existente from public.cpe_ventas_erp where venta_id = p_venta;
  if found then
    if v_existente.ambiente = p_ambiente and v_existente.tipo = p_tipo and v_existente.serie = p_serie
      and v_existente.receptor = btrim(p_receptor) and v_existente.documento = btrim(p_documento)
      and v_existente.direccion = btrim(p_direccion) then return v_existente.id; end if;
    raise exception 'Ya existe un comprobante reservado para esta venta' using errcode = '22023';
  end if;
  insert into public.series_cpe_erp (ambiente, serie, siguiente)
  values (p_ambiente, p_serie, p_primer_numero) on conflict do nothing;
  update public.series_cpe_erp set siguiente = siguiente + 1
  where ambiente = p_ambiente and serie = p_serie and siguiente <= 99999999
  returning siguiente - 1 into strict v_numero;
  insert into public.cpe_ventas_erp
    (venta_id, ambiente, tipo, serie, numero, receptor, documento, direccion, fecha_emision, creado_por)
  values
    (p_venta, p_ambiente, p_tipo, p_serie, v_numero, btrim(p_receptor), btrim(p_documento),
     btrim(p_direccion), (now() at time zone 'America/Lima')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- ---------------------------------------------------------------- Lectura para los documentos
-- Igual que en 20261203001700_documentos_venta, con la condición de pago de la venta.
create or replace function public.documento_venta_erp(p_venta uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_venta public.ventas_taller;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta;
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'venta', jsonb_build_object(
      'id', v_venta.id,
      'numero', v_venta.numero,
      'cliente', v_venta.cliente,
      'documento', v_venta.documento,
      'placa', v_venta.placa,
      'subtotal', v_venta.subtotal,
      'igv', v_venta.igv,
      'total', v_venta.total,
      'registrada', v_venta.registrada,
      'anulada', v_venta.anulada,
      'telefono', (select c.telefono from public.clientes c where c.id = v_venta.cliente_mostrador_id),
      'atendido_por', (select p.nombre from public.perfiles p where p.id = v_venta.registrada_por),
      'forma_pago', v_venta.forma_pago,
      'credito_vence', v_venta.credito_vence
    ),
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'orden', i.orden, 'tipo', i.tipo, 'descripcion', i.descripcion,
        'cantidad', i.cantidad, 'subtotal', i.subtotal,
        'unidad', (select p.unidad from public.productos p where p.legacy_id = i.producto_id)
      ) order by i.orden)
      from public.ventas_taller_items i where i.venta_id = v_venta.id
    ), '[]'::jsonb),
    'cobros', coalesce((
      select jsonb_agg(jsonb_build_object('importe', c.importe, 'medio', c.medio) order by c.registrado)
      from public.ventas_taller_cobros c where c.venta_id = v_venta.id
    ), '[]'::jsonb),
    'devuelto', coalesce((
      select d.importe from public.devoluciones_mostrador d where d.venta_id = v_venta.id
    ), 0),
    'emisor', (
      select jsonb_build_object('nombre', e.nombre, 'nombre_comercial', e.nombre_comercial, 'ruc', e.ruc,
        'direccion', concat_ws(', ', nullif(e.direccion, ''), nullif(e.ciudad, '')),
        'telefono', e.telefono, 'correo', e.email)
      from public.empresa e where e.legacy_id = 'config-empresa'
    ),
    'cpe', case when v_rol in ('admin', 'caja') then (
      select jsonb_build_object('tipo', c.tipo, 'serie', c.serie, 'numero', c.numero, 'estado', c.estado,
        'ambiente', c.ambiente, 'receptor', c.receptor, 'documento', c.documento, 'direccion', c.direccion,
        'fecha_emision', c.fecha_emision, 'pdf', c.pdf)
      from public.cpe_ventas_erp c where c.venta_id = v_venta.id
    ) end
  );
end $$;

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
      ('20261207103800','condicion_pago_venta');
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

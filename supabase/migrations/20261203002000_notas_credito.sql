-- Fase D · Notas de crédito electrónicas.
-- Una venta con boleta o factura aceptada por SUNAT no se puede anular solo en el ERP: primero se
-- emite una nota de crédito total (catálogo 09 de SUNAT). Cuando SUNAT la acepta, la venta puede
-- anularse o devolverse con el flujo normal, que regresa el stock y el dinero.
-- La nota usa la serie del comprobante afectado: F… para facturas, B… para boletas.

alter table public.cpe_ventas_erp add constraint cpe_ventas_erp_id_venta_key unique (id, venta_id);

create table public.notas_credito_erp (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null unique references public.ventas_taller(id),
  cpe_id uuid not null unique,
  ambiente text not null check (ambiente in ('pruebas','produccion')),
  tipo_afectado text not null check (tipo_afectado in ('boleta','factura')),
  serie text not null check (serie ~ '^[BF][A-Z0-9]{3}$'),
  numero integer not null check (numero between 1 and 99999999),
  tipo_nota text not null check (tipo_nota in ('01','02','06')),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  estado text not null default 'preparado'
    check (estado in ('preparado','enviando','pendiente','incierto','aceptado','rechazado')),
  fecha_emision date not null,
  creado_por uuid not null references public.perfiles(id),
  actualizada timestamptz not null default now(),
  codigo text,
  mensaje text check (length(mensaje) <= 500),
  hash text check (length(hash) <= 200),
  pdf text,
  xml text,
  cdr text,
  proveedor text check (proveedor in ('simulado','pse')),
  foreign key (cpe_id, venta_id) references public.cpe_ventas_erp(id, venta_id),
  foreign key (ambiente, serie) references public.series_cpe_erp(ambiente, serie),
  unique (ambiente, serie, numero),
  check ((tipo_afectado = 'factura' and serie like 'F%') or (tipo_afectado = 'boleta' and serie like 'B%'))
);

alter table public.notas_credito_erp enable row level security;
revoke all on public.notas_credito_erp from public, anon, authenticated, service_role;
grant select on public.notas_credito_erp to authenticated;
create policy leer_notas_credito on public.notas_credito_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_notas_credito after insert or update on public.notas_credito_erp
  for each row execute function privado.registrar_auditoria();

create function public.preparar_nota_credito(
  p_venta uuid, p_ambiente text, p_serie text, p_primer_numero integer, p_tipo_nota text, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_existente public.notas_credito_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_serie text := upper(btrim(coalesce(p_serie, '')));
  v_numero int;
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_tipo_nota, '') not in ('01','02','06') or length(v_motivo) not between 3 and 240
    or v_serie !~ '^[BF][A-Z0-9]{3}$' or p_primer_numero is null or p_primer_numero not between 1 and 99999999 then
    raise exception 'Revisa el tipo de nota, el motivo y la serie' using errcode = '22023';
  end if;
  select * into strict v_venta from public.ventas_taller where id = p_venta for update;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta;
  if not found or v_cpe.estado <> 'aceptado' then
    raise exception 'La nota de crédito requiere un comprobante aceptado por SUNAT' using errcode = '22023';
  end if;
  if v_cpe.ambiente <> p_ambiente then
    raise exception 'El comprobante se emitió en otro ambiente' using errcode = '22023';
  end if;
  if left(v_serie, 1) <> left(v_cpe.serie, 1) then
    raise exception 'La serie de la nota debe empezar con la misma letra que el comprobante' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta ya está anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.cpe_ventas_erp where ambiente = p_ambiente and serie = v_serie) then
    raise exception 'La nota de crédito necesita una serie propia, distinta de la de boletas y facturas' using errcode = '22023';
  end if;
  select * into v_existente from public.notas_credito_erp where venta_id = p_venta;
  if found then
    if v_existente.serie = v_serie and v_existente.tipo_nota = p_tipo_nota and v_existente.motivo = v_motivo then
      return v_existente.id;
    end if;
    raise exception 'La venta ya tiene una nota de crédito' using errcode = '22023';
  end if;
  insert into public.series_cpe_erp (ambiente, serie, siguiente)
  values (p_ambiente, v_serie, p_primer_numero) on conflict do nothing;
  update public.series_cpe_erp set siguiente = siguiente + 1
  where ambiente = p_ambiente and serie = v_serie and siguiente <= 99999999
  returning siguiente - 1 into strict v_numero;
  insert into public.notas_credito_erp
    (venta_id, cpe_id, ambiente, tipo_afectado, serie, numero, tipo_nota, motivo, fecha_emision, creado_por)
  values
    (p_venta, v_cpe.id, p_ambiente, v_cpe.tipo, v_serie, v_numero, p_tipo_nota, v_motivo,
     (now() at time zone 'America/Lima')::date, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.iniciar_envio_nota_credito(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.notas_credito_erp set estado = 'enviando', actualizada = now()
  where id = p_id and estado = 'preparado' and fecha_emision = (now() at time zone 'America/Lima')::date;
  return found;
end $$;

-- Solo el servidor, con la clave de servicio, registra lo que responde el proveedor.
create function public.registrar_respuesta_nota_credito(
  p_id uuid, p_estado text, p_codigo text, p_mensaje text, p_hash text,
  p_pdf text, p_xml text, p_cdr text, p_proveedor text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_nota public.notas_credito_erp;
begin
  if coalesce(p_estado, '') not in ('pendiente', 'incierto', 'aceptado', 'rechazado')
     or (p_estado = 'aceptado' and p_codigo is distinct from '0')
     or coalesce(p_proveedor, '') not in ('simulado', 'pse') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  select * into v_nota from public.notas_credito_erp where id = p_id for update;
  if not found or v_nota.estado not in ('enviando', 'pendiente', 'incierto') then
    return false;
  end if;
  if p_proveedor = 'simulado' and v_nota.ambiente <> 'pruebas' then
    raise exception 'El modo simulado solo opera en el ambiente de pruebas' using errcode = '22023';
  end if;
  update public.notas_credito_erp set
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

create function public.notas_credito_por_consultar()
returns table (id uuid, venta_id uuid, serie text, numero integer, estado text, actualizada timestamptz)
language sql stable security definer set search_path = '' as $$
  select n.id, n.venta_id, n.serie, n.numero, n.estado, n.actualizada
  from public.notas_credito_erp n
  where privado.rol_sistema() = 'admin' and n.estado in ('enviando', 'pendiente', 'incierto')
  order by n.actualizada;
$$;

-- Una venta con comprobante solo se anula si SUNAT lo rechazó o si tiene una nota de crédito aceptada.
create or replace function privado.proteger_venta_con_cpe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.anulada is not null and old.anulada is null
    and exists (select 1 from public.cpe_ventas_erp c where c.venta_id = old.id and c.estado <> 'rechazado')
    and not exists (select 1 from public.notas_credito_erp n where n.venta_id = old.id and n.estado = 'aceptado') then
    raise exception 'La venta tiene un comprobante electrónico: emite una nota de crédito antes de anularla' using errcode = '22023';
  end if;
  return new;
end $$;

-- Una venta con nota de crédito ya no recibe cobros.
create function privado.impedir_cobro_con_nota() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.notas_credito_erp where venta_id = new.venta_id) then
    raise exception 'La venta tiene una nota de crédito' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.impedir_cobro_con_nota() from public, anon, authenticated, service_role;
create trigger impedir_cobro_con_nota before insert on public.ventas_taller_cobros
  for each row execute function privado.impedir_cobro_con_nota();

revoke all on function public.preparar_nota_credito(uuid, text, text, integer, text, text),
  public.iniciar_envio_nota_credito(uuid),
  public.registrar_respuesta_nota_credito(uuid, text, text, text, text, text, text, text, text),
  public.notas_credito_por_consultar()
  from public, anon, authenticated, service_role;
grant execute on function public.preparar_nota_credito(uuid, text, text, integer, text, text),
  public.iniciar_envio_nota_credito(uuid), public.notas_credito_por_consultar() to authenticated;
grant execute on function public.registrar_respuesta_nota_credito(uuid, text, text, text, text, text, text, text, text)
  to service_role;

-- El diagnóstico informa también el dashboard, la facturación electrónica y la fase D.
create or replace function public.diagnostico_erp() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'clientes', to_regclass('public.clientes') is not null and exists (
      select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.clientes')
        and attname = 'documento_normalizado' and not attisdropped
    ),
    'taller', to_regprocedure('public.ingresar_visita(jsonb)') is not null
      and to_regprocedure('public.avanzar_visita(jsonb)') is not null,
    'mantenimiento', to_regprocedure('public.programar_mantenimiento_vehiculo(uuid,uuid,text,integer,date)') is not null,
    'ventas', to_regclass('public.resumen_ventas_taller') is not null
      and to_regprocedure('public.crear_venta_taller(uuid,jsonb)') is not null
      and to_regprocedure('public.registrar_cobro_taller(uuid,uuid,numeric,text,text)') is not null,
    'inventario', to_regclass('public.movimientos_stock_erp') is not null
      and to_regprocedure('public.kardex_stock_erp(text,text,integer)') is not null,
    'repuestos_taller', exists (
      select 1 from pg_catalog.pg_constraint
      where conrelid = to_regclass('public.ventas_taller_items')
        and conname = 'ventas_taller_items_origen_repuesto'
    ),
    'mostrador', to_regprocedure('public.crear_venta_mostrador(uuid,uuid,jsonb)') is not null,
    'devoluciones', to_regprocedure('public.devolver_venta_mostrador(uuid,text,jsonb)') is not null,
    'compras', to_regprocedure('public.recibir_compra_erp(uuid,text,date)') is not null
      and to_regprocedure('public.pagar_compra_erp(uuid,uuid,numeric,text,text)') is not null,
    'caja', to_regclass('public.resumen_turnos_caja') is not null
      and to_regprocedure('public.cerrar_turno_caja(uuid,numeric)') is not null
      and exists (
        select 1 from pg_catalog.pg_attribute where attrelid = to_regclass('public.pagos_proveedor_erp')
          and attname = 'movimiento_caja_id' and not attisdropped
      ),
    'reportes', to_regclass('public.resultados_mensuales') is not null
      and to_regprocedure('public.indicadores_ventas_taller()') is not null,
    'documentos_internos', to_regclass('public.documentos_servicio') is not null
      and to_regprocedure('public.registrar_documento_servicio(uuid,uuid,text,text,text,text,numeric,numeric)') is not null,
    'catalogo', to_regprocedure('public.listar_productos_erp(text,text,integer,integer)') is not null
      and to_regprocedure('public.guardar_producto_erp(text,text,text,text,text,text,text,text,text,numeric,numeric,boolean)') is not null,
    'dashboard', to_regprocedure('public.dashboard_erp(text)') is not null,
    'facturacion_electronica', to_regprocedure('public.documento_venta_erp(uuid)') is not null
      and to_regprocedure('public.cpe_por_consultar()') is not null,
    'correcciones', to_regprocedure('public.actualizar_cliente(uuid,text,text,text,boolean)') is not null
      and to_regprocedure('public.editar_compra_erp(uuid,jsonb)') is not null
      and to_regprocedure('public.retirar_sin_trabajo(uuid,text,integer)') is not null,
    'notas_credito', to_regclass('public.notas_credito_erp') is not null
      and to_regprocedure('public.preparar_nota_credito(uuid,text,text,integer,text,text)') is not null
  );
end $$;

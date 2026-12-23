-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (3 archivos)
-- 20261223100000_contabilidad_base.sql … 20261223120000_registro_ventas_notas_parciales.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regclass('public.clientes_busqueda_erp') is not null) then
    raise exception 'Falta una migración anterior (20261220110000_facturar_y_buscar). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.cuentas_contables') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261223100000_contabilidad_base.sql
-- ---------------------------------------------------------------------

-- PT-33.1 · Contabilidad: plan de cuentas, cuentas por operación, reglas de clasificación,
-- asientos manuales y periodos.
--   · Los asientos de ventas, cobros, compras, pagos, caja, bancos e inventario no se digitan:
--     se arman desde las operaciones (20261223110000_contabilidad_libros).
--   · cuentas_operacion dice qué cuenta usa cada operación; el contador la puede cambiar.
--   · Los egresos e ingresos sueltos (caja, banco y cuentas sin compra) se clasifican uno por uno
--     o con reglas por palabra; mientras tanto van a una cuenta transitoria.
--   · Un periodo cerrado guarda la copia de su libro y ya no cambia.
-- Todo es solo para administración. El plan inicial es un punto de partida basado en el PCGE:
-- el contador confirma los códigos y agrega las divisionarias que use.

create table public.cuentas_contables (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[1-9][0-9]{1,11}$'),
  nombre text not null check (length(btrim(nombre)) between 3 and 120),
  activa boolean not null default true,
  creada timestamptz not null default now(),
  creada_por uuid references public.perfiles(id)
);

create table public.cuentas_operacion (
  id uuid primary key default gen_random_uuid(),
  clave text not null unique,
  descripcion text not null,
  orden smallint not null,
  cuenta text not null references public.cuentas_contables(codigo),
  actualizada timestamptz not null default now(),
  actualizada_por uuid references public.perfiles(id)
);

create table public.reglas_contables (
  id uuid primary key default gen_random_uuid(),
  patron text not null check (length(patron) between 3 and 60),
  naturaleza text not null check (naturaleza in ('ingreso', 'egreso')),
  cuenta text not null references public.cuentas_contables(codigo),
  activa boolean not null default true,
  creada timestamptz not null default now(),
  creada_por uuid references public.perfiles(id),
  unique (patron, naturaleza)
);

create table public.clasificaciones_contables (
  id uuid primary key default gen_random_uuid(),
  origen text not null check (origen in ('caja', 'banco', 'cxp')),
  origen_id uuid not null,
  cuenta text not null references public.cuentas_contables(codigo),
  con_igv boolean not null default false,
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id),
  unique (origen, origen_id)
);

create table public.asientos_manuales_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  fecha date not null,
  tipo text not null check (tipo in ('apertura', 'planilla', 'depreciacion', 'provision', 'impuestos', 'ajuste', 'otro')),
  glosa text not null check (length(btrim(glosa)) between 3 and 200),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id),
  anulado timestamptz,
  anulado_por uuid references public.perfiles(id),
  motivo_anulacion text check (length(btrim(motivo_anulacion)) between 3 and 240),
  check (num_nulls(anulado, anulado_por, motivo_anulacion) in (0, 3))
);

create table public.asientos_manuales_lineas_erp (
  id uuid primary key default gen_random_uuid(),
  asiento_id uuid not null references public.asientos_manuales_erp(id),
  orden integer not null,
  cuenta text not null references public.cuentas_contables(codigo),
  debe numeric(12,2) not null check (debe >= 0),
  haber numeric(12,2) not null check (haber >= 0),
  unique (asiento_id, orden),
  check ((debe > 0) <> (haber > 0))
);

create table public.periodos_contables (
  id uuid primary key default gen_random_uuid(),
  periodo date not null check (extract(day from periodo) = 1),
  cerrado timestamptz not null default now(),
  cerrado_por uuid not null references public.perfiles(id),
  reabierto timestamptz,
  reabierto_por uuid references public.perfiles(id),
  motivo_reapertura text check (length(btrim(motivo_reapertura)) between 3 and 240),
  check (num_nulls(reabierto, reabierto_por, motivo_reapertura) in (0, 3))
);
create unique index periodos_contables_cerrado on public.periodos_contables (periodo) where reabierto is null;

-- Copia inmutable del libro al cerrar. Si el mes se reabre, la copia anterior queda como historial.
create table public.libro_diario_cerrado (
  periodo_id uuid not null references public.periodos_contables(id),
  asiento integer not null,
  linea integer not null,
  fecha date not null,
  origen text not null,
  origen_id uuid not null,
  documento text not null,
  comprobante text,
  glosa text not null,
  cuenta text not null,
  cuenta_nombre text not null,
  debe numeric(14,2) not null,
  haber numeric(14,2) not null,
  tercero text,
  tercero_documento text,
  primary key (periodo_id, asiento, linea)
);

do $$
declare t text;
begin
  foreach t in array array['cuentas_contables', 'cuentas_operacion', 'reglas_contables', 'clasificaciones_contables',
    'asientos_manuales_erp', 'asientos_manuales_lineas_erp', 'periodos_contables', 'libro_diario_cerrado'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated using ((select privado.rol_sistema()) = ''admin'')',
      t || '_admin', t);
    if t <> 'libro_diario_cerrado' then
      execute format('create trigger %I after insert or update or delete on public.%I for each row execute function privado.registrar_auditoria()',
        'auditoria_' || t, t);
    end if;
  end loop;
end $$;

insert into public.cuentas_contables (codigo, nombre) values
  ('1011', 'Caja'),
  ('1031', 'Efectivo en tránsito (tarjetas, billeteras y transferencias)'),
  ('1041', 'Cuentas corrientes operativas'),
  ('1212', 'Facturas, boletas y otros comprobantes por cobrar'),
  ('122', 'Anticipos de clientes'),
  ('141', 'Cuentas por cobrar al personal'),
  ('1699', 'Operaciones por clasificar (transitoria)'),
  ('182', 'Seguros pagados por anticipado'),
  ('2011', 'Mercaderías (repuestos e insumos)'),
  ('333', 'Maquinarias y equipos de explotación'),
  ('334', 'Unidades de transporte'),
  ('335', 'Muebles y enseres'),
  ('336', 'Equipos diversos'),
  ('337', 'Herramientas y unidades de reemplazo'),
  ('395', 'Depreciación acumulada'),
  ('40111', 'IGV - cuenta propia'),
  ('40171', 'Impuesto a la renta de tercera categoría'),
  ('4031', 'ESSALUD'),
  ('4032', 'ONP'),
  ('407', 'Administradoras de fondos de pensiones'),
  ('411', 'Remuneraciones por pagar'),
  ('415', 'Beneficios sociales de los trabajadores por pagar'),
  ('4212', 'Facturas y otros comprobantes por pagar'),
  ('44', 'Cuentas por pagar a accionistas, directores y gerentes'),
  ('451', 'Préstamos de instituciones financieras'),
  ('469', 'Otras cuentas por pagar diversas'),
  ('501', 'Capital'),
  ('591', 'Resultados acumulados'),
  ('6011', 'Compras de mercaderías'),
  ('6111', 'Variación de inventarios de mercaderías'),
  ('621', 'Remuneraciones'),
  ('627', 'Seguridad y previsión social'),
  ('629', 'Beneficios sociales de los trabajadores'),
  ('631', 'Transporte, correos y gastos de viaje'),
  ('632', 'Asesoría y consultoría'),
  ('634', 'Mantenimiento y reparaciones'),
  ('635', 'Alquileres'),
  ('636', 'Servicios básicos'),
  ('637', 'Publicidad, publicaciones y relaciones públicas'),
  ('639', 'Otros servicios prestados por terceros'),
  ('641', 'Tributos del gobierno central'),
  ('643', 'Tributos del gobierno local'),
  ('651', 'Seguros'),
  ('656', 'Suministros'),
  ('659', 'Otros gastos de gestión'),
  ('673', 'Intereses por préstamos y otras obligaciones'),
  ('676', 'Pérdida por diferencia de cambio'),
  ('681', 'Depreciación'),
  ('6911', 'Costo de ventas de mercaderías'),
  ('7011', 'Venta de mercaderías'),
  ('7041', 'Prestación de servicios'),
  ('709', 'Devoluciones sobre ventas'),
  ('759', 'Otros ingresos de gestión'),
  ('772', 'Rendimientos ganados'),
  ('776', 'Ganancia por diferencia de cambio'),
  ('881', 'Impuesto a la renta - corriente');

insert into public.cuentas_operacion (orden, clave, cuenta, descripcion) values
  (1, 'caja', '1011', 'Efectivo de los turnos de caja'),
  (2, 'transito', '1031', 'Cobros y pagos sin efectivo, hasta registrarlos en el banco'),
  (3, 'banco', '1041', 'Cuentas bancarias'),
  (4, 'cxc', '1212', 'Ventas por cobrar'),
  (5, 'anticipos', '122', 'Adelantos de clientes'),
  (6, 'por_clasificar', '1699', 'Ingresos y egresos sin clasificar'),
  (7, 'inventario', '2011', 'Existencias'),
  (8, 'igv', '40111', 'IGV de ventas y de compras'),
  (9, 'cxp', '4212', 'Proveedores y otras cuentas por pagar'),
  (10, 'resultados_acumulados', '591', 'Saldos iniciales y resultados de años anteriores'),
  (11, 'compras', '6011', 'Compras de repuestos e insumos'),
  (12, 'variacion', '6111', 'Ingreso de las compras al almacén'),
  (13, 'costo_ventas', '6911', 'Costo de lo vendido y de lo consumido en órdenes'),
  (14, 'ajuste_perdida', '659', 'Faltantes de caja y de inventario'),
  (15, 'ajuste_ganancia', '759', 'Sobrantes de caja y de inventario'),
  (16, 'cambio_perdida', '676', 'Pérdida por tipo de cambio en cobros en dólares'),
  (17, 'cambio_ganancia', '776', 'Ganancia por tipo de cambio en cobros en dólares'),
  (18, 'venta_repuestos', '7011', 'Venta de repuestos'),
  (19, 'venta_servicios', '7041', 'Venta de servicios'),
  (20, 'devolucion_ventas', '709', 'Devoluciones parciales de ventas');

insert into public.reglas_contables (patron, naturaleza, cuenta) values
  ('alquiler', 'egreso', '635'),
  ('internet', 'egreso', '636'),
  ('telefono', 'egreso', '636'),
  ('recibo de luz', 'egreso', '636'),
  ('recibo de agua', 'egreso', '636'),
  ('energia electrica', 'egreso', '636'),
  ('publicidad', 'egreso', '637'),
  ('combustible', 'egreso', '656'),
  ('utiles de oficina', 'egreso', '656'),
  ('flete', 'egreso', '631'),
  ('pasaje', 'egreso', '631'),
  ('honorarios', 'egreso', '632'),
  ('comision bancaria', 'egreso', '639'),
  ('seguro', 'egreso', '651');

create function privado.exigir_contabilidad() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
end $$;

create function privado.texto_regla(p_texto text) returns text
language sql immutable set search_path = '' as $$
  select btrim(regexp_replace(translate(lower(coalesce(p_texto, '')), 'áéíóúüñ', 'aeiouun'), '\s+', ' ', 'g'))
$$;

-- Primer día del primer mes abierto: todo lo anterior se lee de la copia cerrada.
create function privado.inicio_abierto() returns date
language sql stable security definer set search_path = '' as $$
  select coalesce((max(p.periodo) + interval '1 month')::date, date '2000-01-01')
  from public.periodos_contables p where p.reabierto is null
$$;

create function privado.exigir_periodo_abierto(p_fecha date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Mismo bloqueo que el cierre: nadie escribe mientras se copia el libro.
  perform pg_advisory_xact_lock(202612230001);
  if p_fecha is null or not isfinite(p_fecha) or p_fecha < date '2000-01-01' or p_fecha > date '2100-12-31' then
    raise exception 'Indica una fecha válida' using errcode = '22023';
  end if;
  if p_fecha < privado.inicio_abierto() then
    raise exception 'El periodo % está cerrado: reábrelo o usa una fecha posterior', to_char(p_fecha, 'MM/YYYY')
      using errcode = '22023';
  end if;
end $$;

create function privado.exigir_cuenta(p_cuenta text) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.cuentas_contables c where c.codigo = p_cuenta and c.activa) then
    raise exception 'La cuenta % no existe o está inactiva en el plan de cuentas', coalesce(p_cuenta, '(vacía)')
      using errcode = '22023';
  end if;
end $$;

create function public.guardar_cuenta_contable_erp(p_codigo text, p_nombre text, p_activa boolean) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_codigo text := btrim(coalesce(p_codigo, ''));
  v_nombre text := btrim(coalesce(p_nombre, ''));
begin
  perform privado.exigir_contabilidad();
  if v_codigo !~ '^[1-9][0-9]{1,11}$' then
    raise exception 'El código lleva de 2 a 12 dígitos y empieza con el elemento (1 a 9)' using errcode = '22023';
  end if;
  if length(v_nombre) not between 3 and 120 or p_activa is null then
    raise exception 'Escribe el nombre de la cuenta (3 a 120 caracteres)' using errcode = '22023';
  end if;
  if not p_activa and (exists (select 1 from public.cuentas_operacion o where o.cuenta = v_codigo)
    or exists (select 1 from public.reglas_contables r where r.cuenta = v_codigo and r.activa)) then
    raise exception 'La cuenta % se usa en una operación o regla: cámbiala allí antes de desactivarla', v_codigo
      using errcode = '22023';
  end if;
  insert into public.cuentas_contables as c (codigo, nombre, activa, creada_por)
  values (v_codigo, v_nombre, p_activa, auth.uid())
  on conflict (codigo) do update set nombre = excluded.nombre, activa = excluded.activa;
  return v_codigo;
end $$;

create function public.asignar_cuenta_operacion_erp(p_clave text, p_cuenta text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform privado.exigir_contabilidad();
  perform pg_advisory_xact_lock(202612230001);
  perform privado.exigir_cuenta(p_cuenta);
  update public.cuentas_operacion set cuenta = p_cuenta, actualizada = now(), actualizada_por = auth.uid()
  where clave = p_clave;
  if not found then
    raise exception 'Operación contable no encontrada' using errcode = '22023';
  end if;
end $$;

create function public.guardar_regla_contable_erp(p_patron text, p_naturaleza text, p_cuenta text, p_activa boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_patron text := privado.texto_regla(p_patron);
begin
  perform privado.exigir_contabilidad();
  perform pg_advisory_xact_lock(202612230001);
  if length(v_patron) not between 3 and 60 or coalesce(p_naturaleza, '') not in ('ingreso', 'egreso') or p_activa is null then
    raise exception 'La regla necesita una palabra o frase de 3 a 60 caracteres y si es ingreso o egreso' using errcode = '22023';
  end if;
  perform privado.exigir_cuenta(p_cuenta);
  insert into public.reglas_contables (patron, naturaleza, cuenta, activa, creada_por)
  values (v_patron, p_naturaleza, p_cuenta, p_activa, auth.uid())
  on conflict (patron, naturaleza) do update set cuenta = excluded.cuenta, activa = excluded.activa;
end $$;

create function public.clasificar_operacion_erp(p_origen text, p_id uuid, p_cuenta text, p_con_igv boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_fecha date;
  v_egreso boolean;
begin
  perform privado.exigir_contabilidad();
  if p_origen = 'caja' then
    select (m.registrado at time zone 'America/Lima')::date, m.tipo = 'retiro' into v_fecha, v_egreso
    from public.caja_movimientos m where m.id = p_id;
  elsif p_origen = 'banco' then
    select m.fecha, m.naturaleza = 'egreso' into v_fecha, v_egreso
    from public.movimientos_bancarios m where m.id = p_id and m.tipo in ('ingreso', 'egreso');
  elsif p_origen = 'cxp' then
    select c.emitida, true into v_fecha, v_egreso from public.cxp_manual_erp c where c.id = p_id;
  end if;
  if v_fecha is null then
    raise exception 'Operación no encontrada' using errcode = '22023';
  end if;
  perform privado.exigir_periodo_abierto(v_fecha);
  perform privado.exigir_cuenta(p_cuenta);
  if coalesce(p_con_igv, false) and not v_egreso then
    raise exception 'El crédito de IGV solo corresponde a gastos o compras' using errcode = '22023';
  end if;
  insert into public.clasificaciones_contables (origen, origen_id, cuenta, con_igv, registrada_por)
  values (p_origen, p_id, p_cuenta, coalesce(p_con_igv, false), auth.uid())
  on conflict (origen, origen_id) do update
    set cuenta = excluded.cuenta, con_igv = excluded.con_igv, registrada = now(), registrada_por = excluded.registrada_por;
end $$;

create function public.registrar_asiento_manual_erp(p_id uuid, p_fecha date, p_tipo text, p_glosa text, p_lineas jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_glosa text := btrim(coalesce(p_glosa, ''));
  v_linea jsonb;
  v_debe numeric := 0;
  v_haber numeric := 0;
  v_previo public.asientos_manuales_erp;
begin
  perform privado.exigir_contabilidad();
  if p_id is null or coalesce(p_tipo, '') not in ('apertura', 'planilla', 'depreciacion', 'provision', 'impuestos', 'ajuste', 'otro') then
    raise exception 'Elige el tipo de asiento' using errcode = '22023';
  end if;
  if length(v_glosa) not between 3 and 200 then
    raise exception 'Escribe la glosa (3 a 200 caracteres)' using errcode = '22023';
  end if;
  if jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'El asiento necesita entre 2 y 60 líneas' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) not between 2 and 60 then
    raise exception 'El asiento necesita entre 2 y 60 líneas' using errcode = '22023';
  end if;
  perform privado.exigir_periodo_abierto(p_fecha);
  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    if jsonb_typeof(v_linea) is distinct from 'object'
      or coalesce(v_linea->>'debe', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_linea->>'haber', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
      raise exception 'Revisa los importes: solo números con hasta dos decimales' using errcode = '22023';
    end if;
    if ((v_linea->>'debe')::numeric > 0) = ((v_linea->>'haber')::numeric > 0) then
      raise exception 'Cada línea lleva un importe en el debe o en el haber, no en ambos' using errcode = '22023';
    end if;
    perform privado.exigir_cuenta(v_linea->>'cuenta');
    v_debe := v_debe + (v_linea->>'debe')::numeric;
    v_haber := v_haber + (v_linea->>'haber')::numeric;
  end loop;
  if v_debe <> v_haber then
    raise exception 'El asiento no cuadra: debe % y haber %', to_char(v_debe, 'FM999999999990.00'),
      to_char(v_haber, 'FM999999999990.00') using errcode = '22023';
  end if;
  select * into v_previo from public.asientos_manuales_erp where id = p_id;
  if found then
    if v_previo.fecha = p_fecha and v_previo.tipo = p_tipo and v_previo.glosa = v_glosa
      and v_previo.registrado_por = auth.uid()
      and (select jsonb_agg(jsonb_build_array(l.cuenta, l.debe, l.haber) order by l.orden)
        from public.asientos_manuales_lineas_erp l where l.asiento_id = p_id)
        = (select jsonb_agg(jsonb_build_array(l.valor->>'cuenta', (l.valor->>'debe')::numeric(12,2), (l.valor->>'haber')::numeric(12,2)) order by l.orden)
        from jsonb_array_elements(p_lineas) with ordinality l(valor, orden)) then
      return p_id;
    end if;
    raise exception 'La solicitud ya corresponde a otro asiento' using errcode = '22023';
  end if;
  insert into public.asientos_manuales_erp (id, fecha, tipo, glosa, registrado_por)
  values (p_id, p_fecha, p_tipo, v_glosa, auth.uid());
  insert into public.asientos_manuales_lineas_erp (asiento_id, orden, cuenta, debe, haber)
  select p_id, l.orden::integer, l.valor->>'cuenta', (l.valor->>'debe')::numeric, (l.valor->>'haber')::numeric
  from jsonb_array_elements(p_lineas) with ordinality l(valor, orden);
  return p_id;
end $$;

create function public.anular_asiento_manual_erp(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_asiento public.asientos_manuales_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  perform privado.exigir_contabilidad();
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo (3 a 240 caracteres)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(202612230001);
  select * into v_asiento from public.asientos_manuales_erp where id = p_id for update;
  if not found then
    raise exception 'Asiento no encontrado' using errcode = '22023';
  end if;
  if v_asiento.anulado is not null then return; end if;
  if v_asiento.fecha < privado.inicio_abierto() then
    raise exception 'El asiento es de un periodo cerrado: registra el asiento contrario en un mes abierto' using errcode = '22023';
  end if;
  update public.asientos_manuales_erp set anulado = now(), anulado_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_id;
end $$;

revoke all on function privado.exigir_contabilidad(), privado.texto_regla(text), privado.inicio_abierto(),
  privado.exigir_periodo_abierto(date), privado.exigir_cuenta(text)
  from public, anon, authenticated, service_role;
revoke all on function public.guardar_cuenta_contable_erp(text, text, boolean),
  public.asignar_cuenta_operacion_erp(text, text),
  public.guardar_regla_contable_erp(text, text, text, boolean),
  public.clasificar_operacion_erp(text, uuid, text, boolean),
  public.registrar_asiento_manual_erp(uuid, date, text, text, jsonb),
  public.anular_asiento_manual_erp(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_cuenta_contable_erp(text, text, boolean),
  public.asignar_cuenta_operacion_erp(text, text),
  public.guardar_regla_contable_erp(text, text, text, boolean),
  public.clasificar_operacion_erp(text, uuid, text, boolean),
  public.registrar_asiento_manual_erp(uuid, date, text, text, jsonb),
  public.anular_asiento_manual_erp(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261223110000_contabilidad_libros.sql
-- ---------------------------------------------------------------------

-- PT-33.2 y 33.3 · Libros contables armados desde las operaciones, control del mes y cierre.
--
-- Criterios (el contador los confirma):
--   · Se contabilizan TODAS las ventas, tengan o no comprobante: es una sola contabilidad.
--     El control del mes avisa cuáles faltan emitir.
--   · Venta y compra se reconocen al registrarse y al recibirse; la anulación genera el asiento
--     contrario en su propia fecha.
--   · El IGV de una compra es crédito solo con RUC y comprobante del proveedor, igual que en
--     Declaración. Con Nuevo RUS no se separa IGV.
--   · El kardex guarda costos con IGV: para la contabilidad se lleva a valor sin IGV, salvo en
--     Nuevo RUS. Las compras sin crédito de IGV dejan una diferencia que el control muestra.
--   · Lo que no es efectivo pasa por «Efectivo en tránsito» hasta registrarse en el banco.
--   · El consumo de repuestos en una orden va al costo cuando sale del almacén.
--   · Los resultados de años anteriores se presentan como resultados acumulados.

create function privado.dia_lima(p_momento timestamptz) returns date
language sql stable set search_path = '' as $$ select (p_momento at time zone 'America/Lima')::date $$;

-- Cuenta de un movimiento suelto: clasificación propia, regla por palabra o cuenta transitoria.
create function privado.cuenta_de_operacion(p_origen text, p_id uuid, p_texto text, p_naturaleza text)
returns table (cuenta text, con_igv boolean, fuente text)
language sql stable security definer set search_path = '' as $$
  select x.cuenta, x.con_igv, x.fuente from (
    select c.cuenta, c.con_igv, 'manual' as fuente, 1 as orden, 0 as largo
    from public.clasificaciones_contables c where c.origen = p_origen and c.origen_id = p_id
    union all
    select r.cuenta, false, 'regla', 2, -length(r.patron)
    from public.reglas_contables r
    where r.activa and r.naturaleza = p_naturaleza
      and strpos(' ' || privado.texto_regla(p_texto), ' ' || r.patron) > 0
    union all
    select o.cuenta, false, 'pendiente', 3, 0 from public.cuentas_operacion o where o.clave = 'por_clasificar'
  ) x order by x.orden, x.largo, x.cuenta limit 1
$$;

-- Movimientos de caja que no pertenecen a otra operación (gastos, retiros e ingresos sueltos).
create function privado.caja_suelta() returns setof public.caja_movimientos
language sql stable security definer set search_path = '' as $$
  select m.* from public.caja_movimientos m
  where not exists (select 1 from public.adelantos_erp a where a.movimiento_caja_id = m.id or a.movimiento_devolucion_id = m.id)
    and not exists (select 1 from public.devoluciones_mostrador d where d.movimiento_caja_id = m.id)
    and not exists (select 1 from public.pagos_proveedor_erp p where p.movimiento_caja_id = m.id)
    and not exists (select 1 from public.pagos_cxp_manual_erp p where p.movimiento_caja_id = m.id)
    and not exists (select 1 from public.movimientos_bancarios b where b.caja_movimiento_id = m.id)
    and not exists (select 1 from public.ventas_taller_cobros c where c.movimiento_diferencia_id = m.id)
    and not exists (select 1 from privado.devoluciones_parciales_erp d where d.movimiento_caja_id = m.id)
$$;

create function privado.banco_suelto() returns setof public.movimientos_bancarios
language sql stable security definer set search_path = '' as $$
  select m.* from public.movimientos_bancarios m
  where m.tipo in ('ingreso', 'egreso')
    and not exists (select 1 from privado.devoluciones_parciales_erp d where d.movimiento_banco_id = m.id)
$$;

-- Asientos de las operaciones con fecha en [p_desde, p_hasta). Importe positivo = debe.
create function privado.asientos_operacion(p_desde date, p_hasta date)
returns table (fecha date, rango integer, momento timestamptz, origen text, origen_id uuid, clave text, documento text,
  comprobante text, glosa text, linea integer, cuenta text, importe numeric, tercero text, tercero_documento text)
language sql stable security definer set search_path = '' as $$
with k as (
  select jsonb_object_agg(o.clave, o.cuenta) as c from public.cuentas_operacion o
),
v as (
  select t.id, t.registrada, t.anulada, t.cliente, t.documento, t.igv as igv_venta,
    t.subtotal + t.igv as total, privado.codigo_venta(t.numero) as codigo,
    privado.dia_lima(t.registrada) as dia,
    coalesce(privado.regimen_en(privado.dia_lima(t.registrada)) = 'NRUS', false) as nrus,
    coalesce((select sum(i.subtotal) filter (where i.tipo = 'repuesto') / nullif(sum(i.subtotal), 0)
      from public.ventas_taller_items i where i.venta_id = t.id), 0) as parte_repuestos,
    (select case e.tipo when 'factura' then '01' else '03' end || '|' || e.serie || '|' || e.numero
      from public.cpe_ventas_erp e where e.venta_id = t.id and e.ambiente = 'produccion' and e.estado in ('aceptado', 'anulado')
      limit 1) as cpe
  from public.ventas_taller t
),
venta as (
  select v.*, case when v.nrus then 0 else v.igv_venta end as igv,
    v.total - case when v.nrus then 0 else v.igv_venta end as ingreso,
    round((v.total - case when v.nrus then 0 else v.igv_venta end) * v.parte_repuestos, 2) as repuestos
  from v
),
compra as (
  select c.id, c.recibida_en, c.total, c.numero, c.proveedor_nombre, p.ruc,
    upper(btrim(c.referencia_proveedor)) as referencia,
    case when p.ruc is not null and c.referencia_proveedor is not null
      and privado.regimen_en(privado.dia_lima(coalesce(c.recibida_en, c.creada_en))) is distinct from 'NRUS'
      then 1.18 else 1 end as divisor
  from public.compras_erp c join public.proveedores_erp p on p.id = c.proveedor_id
),
cxp as (
  select c.id, c.numero, c.acreedor, c.concepto, c.documento, c.emitida, c.registrada, c.anulada, c.total, x.cuenta,
    (select p.ruc from public.proveedores_erp p where p.id = c.proveedor_id) as ruc,
    case when x.con_igv and privado.regimen_en(c.emitida) is distinct from 'NRUS' then round(c.total / 1.18, 2) else c.total end as base
  from public.cxp_manual_erp c
  cross join lateral privado.cuenta_de_operacion('cxp', c.id, c.concepto, 'egreso') x
),
stock as (
  select g.tipo, g.referencia, g.dia, g.momento,
    round(g.valor / case when privado.regimen_en(g.dia) = 'NRUS' then 1 else 1.18 end, 2) as valor
  from (
    select m.tipo, m.referencia, privado.dia_lima(m.fecha) as dia, min(m.registrado) as momento,
      sum(sign(m.variacion) * m.costo_total) as valor
    from public.movimientos_stock_erp m
    where m.tipo not in ('compra', 'devolucion_proveedor', 'transferencia')
    group by m.tipo, m.referencia, privado.dia_lima(m.fecha)
  ) g
),
banco as (
  select m.id, m.fecha, m.tipo, m.importe, m.concepto, m.operacion, m.registrado, m.anulado, b.nombre as cuenta_banco, x.cuenta as contra,
    case when x.con_igv and privado.regimen_en(m.fecha) is distinct from 'NRUS' then round(m.importe / 1.18, 2) else m.importe end as base
  from public.movimientos_bancarios m
  join public.cuentas_bancarias b on b.id = m.cuenta_id
  left join privado.banco_suelto() s on s.id = m.id
  left join lateral privado.cuenta_de_operacion('banco', m.id, m.concepto, m.naturaleza) x on s.id is not null
  -- El egreso de una devolución parcial por banco ya está en el asiento de la devolución.
  where m.tipo not in ('ingreso', 'egreso') or s.id is not null
),
op as (
  select b.fecha_saldo_inicial as fecha, 0 as rango, b.creada as momento, 'apertura' as origen, b.id as origen_id,
    'banco-inicial' as paso, b.nombre as documento, null::text as comprobante, 'Saldo inicial ' || b.banco || ' ' || b.nombre as glosa,
    null::text as tercero, null::text as tercero_documento,
    jsonb_build_array(jsonb_build_array(k.c->>'banco', b.saldo_inicial),
      jsonb_build_array(k.c->>'resultados_acumulados', -b.saldo_inicial)) as lineas
  from public.cuentas_bancarias b, k
  union all
  select v.dia, 10, v.registrada, 'venta', v.id, 'venta', v.codigo, v.cpe, 'Venta ' || v.codigo, v.cliente, v.documento,
    jsonb_build_array(jsonb_build_array(k.c->>'cxc', v.total), jsonb_build_array(k.c->>'igv', -v.igv),
      jsonb_build_array(k.c->>'venta_repuestos', -v.repuestos), jsonb_build_array(k.c->>'venta_servicios', v.repuestos - v.ingreso))
  from venta v, k
  union all
  select privado.dia_lima(v.anulada), 11, v.anulada, 'venta', v.id, 'anulacion', v.codigo, v.cpe,
    'Anulación de ' || v.codigo, v.cliente, v.documento,
    jsonb_build_array(jsonb_build_array(k.c->>'venta_repuestos', v.repuestos), jsonb_build_array(k.c->>'venta_servicios', v.ingreso - v.repuestos),
      jsonb_build_array(k.c->>'igv', v.igv), jsonb_build_array(k.c->>'cxc', -v.total))
  from venta v, k where v.anulada is not null
  union all
  select privado.dia_lima(d.registrada), 12, d.registrada, 'devolucion', d.id, 'devolucion', v.codigo, null,
    'Devolución parcial de ' || v.codigo, v.cliente, v.documento,
    jsonb_build_array(
      jsonb_build_array(k.c->>'devolucion_ventas', (d.base_cent + case when v.nrus then d.igv_cent else 0 end)::numeric / 100),
      jsonb_build_array(k.c->>'igv', case when v.nrus then 0 else d.igv_cent end::numeric / 100),
      jsonb_build_array(k.c->>'cxc', -(d.base_cent + d.igv_cent)::numeric / 100))
  from privado.devoluciones_parciales_erp d join venta v on v.id = d.venta_id, k
  union all
  select privado.dia_lima(d.registrada), 13, d.registrada, 'devolucion', d.id, 'reembolso', v.codigo, null,
    'Reembolso de ' || v.codigo, v.cliente, v.documento,
    jsonb_build_array(jsonb_build_array(k.c->>'cxc', d.reembolso_cent::numeric / 100),
      jsonb_build_array(case when d.movimiento_banco_id is null then k.c->>'caja' else k.c->>'banco' end, -d.reembolso_cent::numeric / 100))
  from privado.devoluciones_parciales_erp d join venta v on v.id = d.venta_id, k
  union all
  select privado.dia_lima(c.registrado), 20, c.registrado, 'cobro', c.id, 'cobro', v.codigo, null,
    case when c.adelanto_id is null then 'Cobro de ' else 'Aplicación de adelanto a ' end || v.codigo || ' · ' || c.medio, v.cliente, v.documento,
    case when c.adelanto_id is not null then
      jsonb_build_array(jsonb_build_array(k.c->>'anticipos', c.importe), jsonb_build_array(k.c->>'cxc', -c.importe))
    else jsonb_build_array(
      jsonb_build_array(case c.medio when 'efectivo' then k.c->>'caja' else k.c->>'transito' end, coalesce(c.recibido_pen, c.importe)),
      jsonb_build_array(k.c->>'cxc', -c.importe),
      jsonb_build_array(k.c->>'cambio_perdida', greatest(c.importe - coalesce(c.recibido_pen, c.importe), 0)),
      jsonb_build_array(k.c->>'cambio_ganancia', -greatest(coalesce(c.recibido_pen, c.importe) - c.importe, 0))) end
  from public.ventas_taller_cobros c join venta v on v.id = c.venta_id, k
  union all
  select privado.dia_lima(d.registrada), 21, d.registrada, 'devolucion', x.id, 'devolucion-cobro', v.codigo, null,
    'Devolución del cobro de ' || v.codigo || ' · ' || x.medio, v.cliente, v.documento,
    jsonb_build_array(jsonb_build_array(k.c->>'cxc', x.importe),
      jsonb_build_array(case x.medio when 'efectivo' then k.c->>'caja' else k.c->>'transito' end, -x.importe))
  from public.devoluciones_mostrador d join public.devoluciones_mostrador_cobros x on x.devolucion_id = d.id
  join venta v on v.id = d.venta_id, k
  union all
  select privado.dia_lima(a.registrado), 22, a.registrado, 'adelanto', a.id, 'adelanto', coalesce(a.codigo, 'Adelanto'), null,
    'Adelanto de ' || a.documento || ' · ' || a.medio, a.cliente, null,
    jsonb_build_array(jsonb_build_array(case a.medio when 'efectivo' then k.c->>'caja' else k.c->>'transito' end, a.importe),
      jsonb_build_array(k.c->>'anticipos', -a.importe))
  from public.adelantos_erp a, k
  union all
  select privado.dia_lima(a.liberado), 23, a.liberado, 'adelanto', a.id, 'devolucion', coalesce(a.codigo, 'Adelanto'), null,
    'Devolución de adelanto de ' || a.documento, a.cliente, null,
    jsonb_build_array(jsonb_build_array(k.c->>'anticipos', a.importe_devuelto),
      jsonb_build_array(case a.medio when 'efectivo' then k.c->>'caja' else k.c->>'transito' end, -a.importe_devuelto))
  from public.adelantos_erp a, k where a.importe_devuelto > 0
  union all
  select privado.dia_lima(c.recibida_en), 30, c.recibida_en, 'compra', c.id, 'compra', 'OC-' || c.numero, c.referencia,
    'Compra OC-' || c.numero || coalesce(' · ' || c.referencia, ''), c.proveedor_nombre, c.ruc,
    jsonb_build_array(jsonb_build_array(k.c->>'compras', round(c.total / c.divisor, 2)),
      jsonb_build_array(k.c->>'igv', c.total - round(c.total / c.divisor, 2)), jsonb_build_array(k.c->>'cxp', -c.total),
      jsonb_build_array(k.c->>'inventario', round(c.total / c.divisor, 2)), jsonb_build_array(k.c->>'variacion', -round(c.total / c.divisor, 2)))
  from compra c, k where c.recibida_en is not null
  union all
  select privado.dia_lima(d.registrada), 31, d.registrada, 'compra', d.id, 'devolucion-proveedor', 'OC-' || c.numero, null,
    'Devolución a proveedor OC-' || c.numero || ' · ' || d.referencia, c.proveedor_nombre, c.ruc,
    jsonb_build_array(jsonb_build_array(k.c->>'cxp', d.credito), jsonb_build_array(k.c->>'compras', -round(d.credito / c.divisor, 2)),
      jsonb_build_array(k.c->>'igv', round(d.credito / c.divisor, 2) - d.credito),
      jsonb_build_array(k.c->>'variacion', round(d.credito / c.divisor, 2)), jsonb_build_array(k.c->>'inventario', -round(d.credito / c.divisor, 2)))
  from public.devoluciones_proveedor_erp d join compra c on c.id = d.compra_id, k
  union all
  select privado.dia_lima(p.registrado_en), 32, p.registrado_en, 'pago', p.id, 'pago', 'OC-' || c.numero, null,
    'Pago de OC-' || c.numero || ' · ' || p.medio, c.proveedor_nombre, c.ruc,
    jsonb_build_array(jsonb_build_array(k.c->>'cxp', p.importe),
      jsonb_build_array(case p.medio when 'efectivo' then k.c->>'caja' else k.c->>'transito' end, -p.importe))
  from public.pagos_proveedor_erp p join compra c on c.id = p.compra_id, k
  union all
  select c.emitida, 33, c.registrada, 'cxp', c.id, 'cxp', 'CP-' || c.numero, c.documento, c.concepto, c.acreedor, c.ruc,
    jsonb_build_array(jsonb_build_array(c.cuenta, c.base), jsonb_build_array(k.c->>'igv', c.total - c.base), jsonb_build_array(k.c->>'cxp', -c.total))
  from cxp c, k
  union all
  select privado.dia_lima(c.anulada), 34, c.anulada, 'cxp', c.id, 'anulacion', 'CP-' || c.numero, null,
    'Anulación de CP-' || c.numero || ' · ' || c.concepto, c.acreedor, c.ruc,
    jsonb_build_array(jsonb_build_array(k.c->>'cxp', c.total), jsonb_build_array(c.cuenta, -c.base), jsonb_build_array(k.c->>'igv', c.base - c.total))
  from cxp c, k where c.anulada is not null
  union all
  select privado.dia_lima(p.registrado_en), 35, p.registrado_en, 'pago', p.id, 'pago', 'CP-' || c.numero, null,
    'Pago de CP-' || c.numero || ' · ' || p.medio, c.acreedor, c.ruc,
    jsonb_build_array(jsonb_build_array(k.c->>'cxp', p.importe),
      jsonb_build_array(case p.medio when 'efectivo' then k.c->>'caja' else k.c->>'transito' end, -p.importe))
  from public.pagos_cxp_manual_erp p join cxp c on c.id = p.cxp_id, k
  union all
  select privado.dia_lima(m.registrado), 40, m.registrado, 'caja', m.id, 'caja',
    case m.tipo when 'ingreso' then 'Ingreso de caja' else 'Egreso de caja' end, null, m.concepto, null, null,
    case when m.tipo = 'ingreso' then
      jsonb_build_array(jsonb_build_array(k.c->>'caja', m.importe), jsonb_build_array(x.cuenta, -m.importe))
    else jsonb_build_array(jsonb_build_array(x.cuenta, b.base), jsonb_build_array(k.c->>'igv', m.importe - b.base),
      jsonb_build_array(k.c->>'caja', -m.importe)) end
  from k, privado.caja_suelta() m
  cross join lateral privado.cuenta_de_operacion('caja', m.id, m.concepto, case m.tipo when 'ingreso' then 'ingreso' else 'egreso' end) x
  cross join lateral (select case when x.con_igv and privado.regimen_en(privado.dia_lima(m.registrado)) is distinct from 'NRUS'
    then round(m.importe / 1.18, 2) else m.importe end as base) b
  union all
  select privado.dia_lima(c.cerrado), 41, c.cerrado, 'caja', c.id, 'arqueo', 'Arqueo', null,
    case when c.diferencia > 0 then 'Sobrante de caja' else 'Faltante de caja' end || coalesce(' · ' || c.explicacion, ''), null, null,
    jsonb_build_array(jsonb_build_array(k.c->>'caja', c.diferencia),
      jsonb_build_array(case when c.diferencia > 0 then k.c->>'ajuste_ganancia' else k.c->>'ajuste_perdida' end, -c.diferencia))
  from public.caja_cierres c, k where c.reabierto is null and c.diferencia <> 0
  union all
  -- Banco: el movimiento y, si se anuló, su contrario en la fecha de anulación.
  select case s.signo when 1 then m.fecha else privado.dia_lima(m.anulado) end, 50 + (1 - s.signo) / 2,
    case s.signo when 1 then m.registrado else m.anulado end, 'banco', m.id,
    case s.signo when 1 then 'banco' else 'anulacion' end, m.cuenta_banco || coalesce(' · op. ' || m.operacion, ''), null,
    case s.signo when 1 then '' else 'Anulación: ' end || m.concepto, null, null,
    case m.tipo
      when 'deposito_caja' then jsonb_build_array(jsonb_build_array(k.c->>'banco', s.signo * m.importe), jsonb_build_array(k.c->>'caja', -s.signo * m.importe))
      when 'cobro' then jsonb_build_array(jsonb_build_array(k.c->>'banco', s.signo * m.importe), jsonb_build_array(k.c->>'transito', -s.signo * m.importe))
      when 'ingreso' then jsonb_build_array(jsonb_build_array(k.c->>'banco', s.signo * m.importe), jsonb_build_array(m.contra, -s.signo * m.importe))
      when 'egreso' then jsonb_build_array(jsonb_build_array(m.contra, s.signo * m.base), jsonb_build_array(k.c->>'igv', s.signo * (m.importe - m.base)),
        jsonb_build_array(k.c->>'banco', -s.signo * m.importe))
      else jsonb_build_array(jsonb_build_array(k.c->>'transito', s.signo * m.importe), jsonb_build_array(k.c->>'banco', -s.signo * m.importe)) end
  from k, banco m cross join (values (1), (-1)) s(signo) where s.signo = 1 or m.anulado is not null
  union all
  select s.dia, 60, s.momento, 'inventario', s.referencia, s.tipo, 'Kardex', null,
    case s.tipo when 'venta' then 'Costo de repuestos vendidos' when 'consumo' then 'Repuestos consumidos en orden de trabajo'
      when 'devolucion' then 'Reingreso de repuestos devueltos' when 'saldo_inicial' then 'Saldo inicial de existencias'
      when 'merma' then 'Merma de existencias' when 'conteo' then 'Ajuste por conteo físico' else 'Ajuste de existencias' end, null, null,
    jsonb_build_array(jsonb_build_array(k.c->>'inventario', s.valor),
      jsonb_build_array(case when s.tipo in ('venta', 'consumo', 'devolucion') then k.c->>'costo_ventas'
        when s.tipo = 'saldo_inicial' then k.c->>'resultados_acumulados'
        when s.valor > 0 then k.c->>'ajuste_ganancia' else k.c->>'ajuste_perdida' end, -s.valor))
  from stock s, k
  union all
  select a.fecha, 70, a.registrado, 'manual', a.id, 'manual', 'AM-' || a.numero, null, a.glosa, null, null,
    (select jsonb_agg(jsonb_build_array(l.cuenta, l.debe - l.haber) order by l.orden)
      from public.asientos_manuales_lineas_erp l where l.asiento_id = a.id)
  from public.asientos_manuales_erp a where a.anulado is null
)
select op.fecha, op.rango, op.momento, op.origen, op.origen_id, op.origen || ':' || op.origen_id || ':' || op.paso,
  op.documento, op.comprobante, op.glosa, l.orden::integer, l.valor->>0, (l.valor->>1)::numeric, op.tercero, op.tercero_documento
from op cross join lateral jsonb_array_elements(op.lineas) with ordinality l(valor, orden)
where op.fecha >= p_desde and op.fecha < p_hasta and (l.valor->>1)::numeric <> 0
$$;

-- Libro diario de [p_desde, p_hasta): copia cerrada más lo calculado de los meses abiertos.
create function privado.libro_diario(p_desde date, p_hasta date)
returns table (periodo date, asiento integer, linea integer, fecha date, origen text, origen_id uuid, documento text, comprobante text,
  glosa text, cuenta text, cuenta_nombre text, debe numeric, haber numeric, tercero text, tercero_documento text, cerrado boolean)
language sql stable security definer set search_path = '' as $$
  select p.periodo, l.asiento, l.linea, l.fecha, l.origen, l.origen_id, l.documento, l.comprobante, l.glosa, l.cuenta, l.cuenta_nombre,
    l.debe, l.haber, l.tercero, l.tercero_documento, true
  from public.periodos_contables p join public.libro_diario_cerrado l on l.periodo_id = p.id
  where p.reabierto is null and l.fecha >= p_desde and l.fecha < p_hasta
  union all
  select a.periodo, a.asiento, a.linea, a.fecha, a.origen, a.origen_id, a.documento, a.comprobante, a.glosa, a.cuenta, c.nombre,
    greatest(a.importe, 0), greatest(-a.importe, 0), a.tercero, a.tercero_documento, false
  from (
    select o.*, date_trunc('month', o.fecha)::date as periodo,
      dense_rank() over (partition by date_trunc('month', o.fecha) order by o.fecha, o.rango, o.momento, o.clave)::integer as asiento
    -- Desde el primer día del mes: la numeración no depende del rango consultado.
    from privado.asientos_operacion(greatest(date_trunc('month', p_desde)::date, privado.inicio_abierto()), p_hasta) o
  ) a
  join public.cuentas_contables c on c.codigo = a.cuenta
  where a.fecha >= p_desde
$$;

create function privado.rango_periodos(p_desde text, p_hasta text, out desde date, out hasta date)
language plpgsql stable set search_path = '' as $$
begin
  desde := privado.periodo_inicio(p_desde);
  hasta := (privado.periodo_inicio(p_hasta) + interval '1 month')::date;
  if hasta <= desde or hasta > (desde + interval '12 months')::date then
    raise exception 'Elige un rango de 1 a 12 meses, del más antiguo al más reciente' using errcode = '22023';
  end if;
end $$;

create function public.libro_diario_erp(p_desde text, p_hasta text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  perform privado.exigir_contabilidad();
  select * into r from privado.rango_periodos(p_desde, p_hasta);
  return (
    with l as materialized (select * from privado.libro_diario(r.desde, r.hasta))
    select jsonb_build_object('desde', p_desde, 'hasta', p_hasta,
      'cerrado', privado.inicio_abierto() >= r.hasta,
      'debe', coalesce(sum(l.debe), 0), 'haber', coalesce(sum(l.haber), 0),
      'asientos', count(distinct (l.periodo, l.asiento)),
      'filas', coalesce(jsonb_agg(jsonb_build_object('periodo', to_char(l.periodo, 'YYYY-MM'), 'asiento', l.asiento, 'linea', l.linea,
        'fecha', l.fecha, 'origen', l.origen, 'origen_id', l.origen_id, 'documento', l.documento, 'comprobante', l.comprobante,
        'glosa', l.glosa, 'cuenta', l.cuenta, 'nombre', l.cuenta_nombre, 'debe', l.debe, 'haber', l.haber,
        'tercero', l.tercero, 'tercero_documento', l.tercero_documento) order by l.periodo, l.asiento, l.linea), '[]'::jsonb))
    from l);
end $$;

-- Saldos por cuenta. El resultado de años anteriores pasa a resultados acumulados.
create function privado.saldos_contables(p_desde date, p_hasta date)
returns table (cuenta text, nombre text, inicial numeric, debe numeric, haber numeric)
language sql stable security definer set search_path = '' as $$
  with acumulado as (select o.cuenta from public.cuentas_operacion o where o.clave = 'resultados_acumulados'),
  l as (
    select case when d.fecha < date_trunc('year', p_desde)::date and d.cuenta ~ '^[678]' then a.cuenta else d.cuenta end as cuenta,
      d.fecha, d.debe, d.haber
    from privado.libro_diario(date '2000-01-01', p_hasta) d, acumulado a
  )
  select l.cuenta, c.nombre, coalesce(sum(l.debe - l.haber) filter (where l.fecha < p_desde), 0),
    coalesce(sum(l.debe) filter (where l.fecha >= p_desde), 0), coalesce(sum(l.haber) filter (where l.fecha >= p_desde), 0)
  from l join public.cuentas_contables c on c.codigo = l.cuenta
  group by l.cuenta, c.nombre
$$;

create function public.balance_comprobacion_erp(p_desde text, p_hasta text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r record;
begin
  perform privado.exigir_contabilidad();
  select * into r from privado.rango_periodos(p_desde, p_hasta);
  if extract(year from r.desde) <> extract(year from r.hasta - 1) then
    raise exception 'El balance de comprobación se consulta dentro de un mismo año' using errcode = '22023';
  end if;
  return jsonb_build_object('desde', p_desde, 'hasta', p_hasta, 'cerrado', privado.inicio_abierto() >= r.hasta,
    'filas', (select coalesce(jsonb_agg(jsonb_build_object('cuenta', s.cuenta, 'nombre', s.nombre, 'inicial', s.inicial,
      'debe', s.debe, 'haber', s.haber, 'final', s.inicial + s.debe - s.haber) order by s.cuenta collate "C"), '[]'::jsonb)
      from privado.saldos_contables(r.desde, r.hasta) s where s.inicial <> 0 or s.debe <> 0 or s.haber <> 0));
end $$;

create function public.libro_mayor_erp(p_cuenta text, p_desde text, p_hasta text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  r record;
  v_inicial numeric;
begin
  perform privado.exigir_contabilidad();
  select * into r from privado.rango_periodos(p_desde, p_hasta);
  if extract(year from r.desde) <> extract(year from r.hasta - 1) then
    raise exception 'El libro mayor se consulta dentro de un mismo año' using errcode = '22023';
  end if;
  if not exists (select 1 from public.cuentas_contables c where c.codigo = p_cuenta) then
    raise exception 'Cuenta no encontrada en el plan de cuentas' using errcode = '22023';
  end if;
  select coalesce(sum(s.inicial), 0) into v_inicial from privado.saldos_contables(r.desde, r.hasta) s where s.cuenta = p_cuenta;
  return jsonb_build_object('cuenta', p_cuenta, 'nombre', (select c.nombre from public.cuentas_contables c where c.codigo = p_cuenta),
    'desde', p_desde, 'hasta', p_hasta, 'inicial', v_inicial,
    'filas', (select coalesce(jsonb_agg(jsonb_build_object('periodo', to_char(x.periodo, 'YYYY-MM'), 'asiento', x.asiento, 'linea', x.linea,
        'fecha', x.fecha, 'origen', x.origen, 'origen_id', x.origen_id, 'documento', x.documento, 'glosa', x.glosa, 'tercero', x.tercero,
        'debe', x.debe, 'haber', x.haber, 'saldo', v_inicial + x.corrido) order by x.periodo, x.asiento, x.linea), '[]'::jsonb)
      from (select l.*, sum(l.debe - l.haber) over (order by l.periodo, l.asiento, l.linea) as corrido
        from privado.libro_diario(r.desde, r.hasta) l where l.cuenta = p_cuenta) x));
end $$;

create function public.estados_financieros_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_mes date;
  v_fin date;
  v_anio date;
begin
  perform privado.exigir_contabilidad();
  v_mes := privado.periodo_inicio(p_periodo);
  v_fin := (v_mes + interval '1 month')::date;
  v_anio := date_trunc('year', v_mes)::date;
  return (
    with l as materialized (select d.fecha, d.cuenta, d.debe - d.haber as saldo from privado.libro_diario(date '2000-01-01', v_fin) d),
    s as (
      select l.cuenta, c.nombre, sum(l.saldo) as saldo, coalesce(sum(l.saldo) filter (where l.fecha >= v_mes), 0) as mes,
        coalesce(sum(l.saldo) filter (where l.fecha >= (v_mes - interval '1 month')::date and l.fecha < v_mes), 0) as mes_anterior,
        coalesce(sum(l.saldo) filter (where l.fecha >= v_anio), 0) as anio
      from l join public.cuentas_contables c on c.codigo = l.cuenta group by l.cuenta, c.nombre
    )
    select jsonb_build_object('periodo', p_periodo, 'cerrado', privado.inicio_abierto() >= v_fin,
      'resultados', coalesce((select jsonb_agg(jsonb_build_object('cuenta', s.cuenta, 'nombre', s.nombre,
        'mes', -s.mes, 'mes_anterior', -s.mes_anterior, 'anio', -s.anio) order by s.cuenta collate "C")
        from s where s.cuenta ~ '^[678]' and (s.mes <> 0 or s.mes_anterior <> 0 or s.anio <> 0)), '[]'::jsonb),
      'situacion', coalesce((select jsonb_agg(jsonb_build_object('cuenta', s.cuenta, 'nombre', s.nombre, 'saldo', s.saldo)
        order by s.cuenta collate "C") from s where s.cuenta ~ '^[1-5]' and s.saldo <> 0), '[]'::jsonb),
      'resultado_anio', -coalesce((select sum(s.anio) from s where s.cuenta ~ '^[678]'), 0),
      'resultado_anteriores', -coalesce((select sum(s.saldo - s.anio) from s where s.cuenta ~ '^[678]'), 0)));
end $$;

create function privado.movimientos_por_clasificar(p_desde date, p_hasta date)
returns table (origen text, id uuid, fecha date, naturaleza text, documento text, concepto text, importe numeric,
  cuenta text, con_igv boolean, fuente text)
language sql stable security definer set search_path = '' as $$
  select m.origen, m.id, m.fecha, m.naturaleza, m.documento, m.concepto, m.importe, x.cuenta, x.con_igv, x.fuente
  from (
    select 'caja' as origen, c.id, privado.dia_lima(c.registrado) as fecha,
      case c.tipo when 'ingreso' then 'ingreso' else 'egreso' end as naturaleza, 'Caja' as documento, c.concepto, c.concepto as texto, c.importe
    from privado.caja_suelta() c
    union all
    select 'banco', b.id, b.fecha, b.naturaleza, 'Banco' || coalesce(' · op. ' || b.operacion, ''), b.concepto, b.concepto, b.importe
    from privado.banco_suelto() b where b.anulado is null
    union all
    select 'cxp', c.id, c.emitida, 'egreso', 'CP-' || c.numero || coalesce(' · ' || c.documento, ''), c.acreedor || ' · ' || c.concepto, c.concepto, c.total
    from public.cxp_manual_erp c where c.anulada is null
  ) m
  cross join lateral privado.cuenta_de_operacion(m.origen, m.id, m.texto, m.naturaleza) x
  where m.fecha >= p_desde and m.fecha < p_hasta
$$;

create function public.clasificacion_contable_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_mes date;
begin
  perform privado.exigir_contabilidad();
  v_mes := privado.periodo_inicio(p_periodo);
  return jsonb_build_object('periodo', p_periodo, 'cerrado', v_mes < privado.inicio_abierto(),
    'filas', (select coalesce(jsonb_agg(to_jsonb(m) order by (m.fuente = 'pendiente') desc, m.fecha, m.id), '[]'::jsonb)
      from privado.movimientos_por_clasificar(v_mes, (v_mes + interval '1 month')::date) m));
end $$;

-- Revisión del mes: lo que un contador verifica antes de cerrar.
-- Estados: ok, aviso (se puede cerrar) y bloqueo (hay que resolverlo).
create function privado.control_mes(p_mes date)
returns table (orden integer, clave text, estado text, cantidad bigint, importe numeric)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_fin date := (p_mes + interval '1 month')::date;
  v_desde timestamptz := p_mes::timestamp at time zone 'America/Lima';
  v_hasta timestamptz := v_fin::timestamp at time zone 'America/Lima';
  v_cerrado boolean := p_mes < privado.inicio_abierto();
  v_n bigint := 0;
  v_m numeric := 0;
  v_inventario numeric := 0;
begin
  return query select 1, 'mes_terminado', case when privado.hoy_lima() >= v_fin then 'ok' else 'bloqueo' end, 0::bigint, 0::numeric;

  if not v_cerrado then
    select count(distinct date_trunc('month', a.fecha)) into v_n from privado.asientos_operacion(privado.inicio_abierto(), p_mes) a;
  end if;
  return query select 2, 'meses_anteriores', case when v_n = 0 then 'ok' else 'bloqueo' end, v_n, 0::numeric;

  select count(*), coalesce(sum(abs(x.d)), 0) into v_n, v_m from (
    select sum(l.debe - l.haber) as d from privado.libro_diario(p_mes, v_fin) l group by l.asiento having sum(l.debe - l.haber) <> 0) x;
  return query select 3, 'asientos_cuadrados', case when v_n = 0 then 'ok' else 'bloqueo' end, v_n, v_m;

  if v_cerrado then
    v_n := 0; v_m := 0;
  else
    select count(*), coalesce(sum(m.importe), 0) into v_n, v_m from privado.movimientos_por_clasificar(p_mes, v_fin) m where m.fuente = 'pendiente';
  end if;
  return query select 4, 'por_clasificar', case when v_n = 0 then 'ok' else 'bloqueo' end, v_n, v_m;

  select count(*) into v_n from public.caja_turnos t where t.cerrada is null and t.abierta < v_hasta;
  return query select 5, 'turnos_abiertos', case when v_n = 0 then 'ok' else 'aviso' end, v_n, 0::numeric;

  select count(*), coalesce(sum(v.subtotal + v.igv), 0) into v_n, v_m from public.ventas_taller v
  where v.registrada >= v_desde and v.registrada < v_hasta and v.anulada is null
    and not exists (select 1 from public.cpe_ventas_erp c where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado');
  return query select 6, 'ventas_sin_comprobante', case when v_n = 0 then 'ok' else 'aviso' end, v_n, v_m;

  select count(*), coalesce(sum(c.total), 0) into v_n, v_m from public.compras_erp c join public.proveedores_erp p on p.id = c.proveedor_id
  where c.recibida_en >= v_desde and c.recibida_en < v_hasta and c.anulada is null and (p.ruc is null or c.referencia_proveedor is null);
  return query select 7, 'compras_sin_comprobante', case when v_n = 0 then 'ok' else 'aviso' end, v_n, v_m;

  select count(*) into v_n from public.cuentas_bancarias b where b.activa and b.fecha_saldo_inicial < v_fin
    and not exists (select 1 from public.conciliaciones_bancarias c where c.cuenta_id = b.id and c.mes = p_mes and c.reemplazada is null);
  return query select 8, 'bancos_sin_conciliar', case when v_n = 0 then 'ok' else 'aviso' end, v_n, 0::numeric;

  select coalesce(sum(l.debe - l.haber) filter (where o.clave = 'transito'), 0),
    coalesce(sum(l.debe - l.haber) filter (where o.clave = 'inventario'), 0) into v_m, v_inventario
  from privado.libro_diario(date '2000-01-01', v_fin) l join public.cuentas_operacion o on o.cuenta = l.cuenta and o.clave in ('transito', 'inventario');
  return query select 9, 'efectivo_en_transito', case when v_m = 0 then 'ok' else 'aviso' end, 0::bigint, v_m;

  -- Existencias según kardex (sin IGV, salvo Nuevo RUS) frente al saldo contable.
  select v_inventario - coalesce(round(sum(x.saldo_valor) / case when privado.regimen_en(p_mes) = 'NRUS' then 1 else 1.18 end, 2), 0) into v_m
  from (select distinct on (m.producto_id, m.almacen) m.saldo_valor from public.movimientos_stock_erp m
    where m.fecha < v_hasta order by m.producto_id, m.almacen, m.fecha desc, m.secuencia desc) x;
  return query select 10, 'inventario_kardex', case when abs(v_m) < 1 then 'ok' else 'aviso' end, 0::bigint, v_m;

  if v_cerrado then
    select count(*) into v_n from (
      (select a.origen, a.origen_id, a.fecha, a.cuenta, sum(a.importe) from privado.asientos_operacion(p_mes, v_fin) a group by 1, 2, 3, 4
       except select l.origen, l.origen_id, l.fecha, l.cuenta, sum(l.debe - l.haber) from privado.libro_diario(p_mes, v_fin) l group by 1, 2, 3, 4)
      union all
      (select l.origen, l.origen_id, l.fecha, l.cuenta, sum(l.debe - l.haber) from privado.libro_diario(p_mes, v_fin) l group by 1, 2, 3, 4
       except select a.origen, a.origen_id, a.fecha, a.cuenta, sum(a.importe) from privado.asientos_operacion(p_mes, v_fin) a group by 1, 2, 3, 4)) x;
    return query select 11, 'cambios_tras_cierre', case when v_n = 0 then 'ok' else 'aviso' end, v_n, 0::numeric;
  end if;
end $$;

create function public.control_contable_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_mes date;
  v_ultimo date;
begin
  perform privado.exigir_contabilidad();
  v_mes := privado.periodo_inicio(p_periodo);
  v_ultimo := (privado.inicio_abierto() - interval '1 month')::date;
  return jsonb_build_object('periodo', p_periodo, 'cerrado', v_mes < privado.inicio_abierto(),
    'ultimo_cerrado', case when v_ultimo >= date '2000-01-01' then to_char(v_ultimo, 'YYYY-MM') end,
    'controles', (select jsonb_agg(to_jsonb(c) order by c.orden) from privado.control_mes(v_mes) c));
end $$;

create function public.cerrar_periodo_contable_erp(p_periodo text) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_mes date;
  v_id uuid := gen_random_uuid();
  v_libro jsonb;
  v_lineas integer;
begin
  perform privado.exigir_contabilidad();
  v_mes := privado.periodo_inicio(p_periodo);
  perform pg_advisory_xact_lock(202612230001);
  if v_mes < privado.inicio_abierto() then
    raise exception 'El periodo ya está cerrado' using errcode = '22023';
  end if;
  if exists (select 1 from privado.control_mes(v_mes) c where c.estado = 'bloqueo') then
    raise exception 'Resuelve los puntos marcados como bloqueo antes de cerrar el mes' using errcode = '22023';
  end if;
  -- La copia se arma antes de marcar el cierre: después, el libro se lee de la copia.
  select coalesce(jsonb_agg(to_jsonb(l)), '[]'::jsonb) into v_libro
  from privado.libro_diario(v_mes, (v_mes + interval '1 month')::date) l;
  insert into public.periodos_contables (id, periodo, cerrado_por) values (v_id, v_mes, auth.uid());
  insert into public.libro_diario_cerrado (periodo_id, asiento, linea, fecha, origen, origen_id, documento, comprobante, glosa,
    cuenta, cuenta_nombre, debe, haber, tercero, tercero_documento)
  select v_id, l.asiento, l.linea, l.fecha, l.origen, l.origen_id, l.documento, l.comprobante, l.glosa, l.cuenta, l.cuenta_nombre,
    l.debe, l.haber, l.tercero, l.tercero_documento
  from jsonb_to_recordset(v_libro) as l(asiento integer, linea integer, fecha date, origen text, origen_id uuid, documento text,
    comprobante text, glosa text, cuenta text, cuenta_nombre text, debe numeric, haber numeric, tercero text, tercero_documento text);
  get diagnostics v_lineas = row_count;
  return v_lineas;
end $$;

create function public.reabrir_periodo_contable_erp(p_periodo text, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_mes date;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  perform privado.exigir_contabilidad();
  v_mes := privado.periodo_inicio(p_periodo);
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la reapertura (3 a 240 caracteres)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(202612230001);
  if (v_mes + interval '1 month')::date <> privado.inicio_abierto() then
    raise exception 'Solo se reabre el último mes cerrado' using errcode = '22023';
  end if;
  update public.periodos_contables set reabierto = now(), reabierto_por = auth.uid(), motivo_reapertura = v_motivo
  where periodo = v_mes and reabierto is null;
end $$;

revoke all on function privado.dia_lima(timestamptz), privado.cuenta_de_operacion(text, uuid, text, text),
  privado.caja_suelta(), privado.banco_suelto(), privado.asientos_operacion(date, date), privado.libro_diario(date, date),
  privado.rango_periodos(text, text), privado.saldos_contables(date, date), privado.movimientos_por_clasificar(date, date),
  privado.control_mes(date)
  from public, anon, authenticated, service_role;
revoke all on function public.libro_diario_erp(text, text), public.balance_comprobacion_erp(text, text),
  public.libro_mayor_erp(text, text, text), public.estados_financieros_erp(text), public.clasificacion_contable_erp(text),
  public.control_contable_erp(text), public.cerrar_periodo_contable_erp(text), public.reabrir_periodo_contable_erp(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.libro_diario_erp(text, text), public.balance_comprobacion_erp(text, text),
  public.libro_mayor_erp(text, text, text), public.estados_financieros_erp(text), public.clasificacion_contable_erp(text),
  public.control_contable_erp(text), public.cerrar_periodo_contable_erp(text), public.reabrir_periodo_contable_erp(text, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261223120000_registro_ventas_notas_parciales.sql
-- ---------------------------------------------------------------------

-- PT-33.4 · El Registro de Ventas incluye las notas de crédito parciales (20261218130000), que ya
-- restaba Declaración: sin ellas los dos reportes no cuadraban. Mantiene permisos y formato.

create or replace function public.registro_ventas_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inicio date;
  v_fin date;
  v_regimen text;
  v_filas jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_inicio := privado.periodo_inicio(p_periodo);
  v_fin := (v_inicio + interval '1 month')::date;
  v_regimen := privado.regimen_en(v_inicio);

  with filas as (
    select c.fecha_emision as fecha,
      case c.tipo when 'factura' then '01' else '03' end as tipo,
      c.serie, c.numero,
      case c.tipo when 'factura' then '6' else '1' end as tipo_documento,
      c.documento, c.receptor,
      v.subtotal as base, v.igv, v.total, c.estado,
      null::text as modifica,
      (select string_agg(x.nota, ', ' order by x.nota) from (
        select n.serie || '-' || n.numero as nota from public.notas_credito_erp n
        where n.venta_id = c.venta_id and n.ambiente = 'produccion'
        union all
        select p.serie || '-' || p.numero from public.notas_credito_parciales_erp p
        where p.cpe_id = c.id and p.ambiente = 'produccion' and p.estado <> 'rechazado') x) as nota_credito,
      v.numero as venta, 1 as orden
    from public.cpe_ventas_erp c
    join public.ventas_taller v on v.id = c.venta_id
    where c.ambiente = 'produccion' and c.fecha_emision >= v_inicio and c.fecha_emision < v_fin
    union all
    select n.fecha_emision,
      '07', n.serie, n.numero,
      case c.tipo when 'factura' then '6' else '1' end,
      c.documento, c.receptor,
      -v.subtotal, -v.igv, -v.total, n.estado,
      case c.tipo when 'factura' then '01' else '03' end || ' ' || c.serie || '-' || c.numero,
      null,
      v.numero, 2
    from public.notas_credito_erp n
    join public.cpe_ventas_erp c on c.id = n.cpe_id
    join public.ventas_taller v on v.id = n.venta_id
    where n.ambiente = 'produccion' and n.fecha_emision >= v_inicio and n.fecha_emision < v_fin
    union all
    select p.fecha_emision,
      '07', p.serie, p.numero,
      case c.tipo when 'factura' then '6' else '1' end,
      c.documento, c.receptor,
      -p.base, -p.igv, -p.total, p.estado,
      case c.tipo when 'factura' then '01' else '03' end || ' ' || c.serie || '-' || c.numero,
      null,
      v.numero, 2
    from public.notas_credito_parciales_erp p
    join public.cpe_ventas_erp c on c.id = p.cpe_id
    join public.ventas_taller v on v.id = p.venta_id
    where p.ambiente = 'produccion' and p.fecha_emision >= v_inicio and p.fecha_emision < v_fin
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'fecha', fecha, 'tipo', tipo, 'serie', serie, 'numero', numero,
      'tipo_documento', tipo_documento, 'documento', documento, 'receptor', receptor,
      'base', base, 'igv', igv, 'total', total, 'estado', estado,
      'modifica', modifica, 'nota_credito', nota_credito, 'venta', venta
    ) order by fecha, orden, serie, numero), '[]'::jsonb)
  into v_filas from filas;

  return jsonb_build_object(
    'periodo', p_periodo,
    'regimen', v_regimen,
    'aplica', v_regimen is distinct from 'NRUS',
    'filas', v_filas,
    'cantidad', jsonb_array_length(v_filas),
    'base', coalesce((select sum((f->>'base')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'igv', coalesce((select sum((f->>'igv')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'total', coalesce((select sum((f->>'total')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'no_aceptados', (select count(*) from jsonb_array_elements(v_filas) f where f->>'estado' <> 'aceptado')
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
      ('20261223100000','contabilidad_base'),
      ('20261223110000','contabilidad_libros'),
      ('20261223120000','registro_ventas_notas_parciales');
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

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

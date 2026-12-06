-- PT-10.3 · Cuentas bancarias, depósitos y conciliación mensual.
--
-- * cuentas_bancarias: cuentas de la empresa (solo soles por ahora), con saldo inicial a
--   una fecha y los medios de cobro que llegan a cada una (transferencia, tarjeta, Yape,
--   Plin). Un medio llega a una sola cuenta activa.
-- * movimientos_bancarios: todo lo que entra o sale de una cuenta. El saldo es el saldo
--   inicial más la suma de movimientos no anulados. Nada se borra: se anula con motivo.
--     - deposito_caja: sale de la caja (retiro del turno abierto) y entra a la cuenta.
--     - cobro: un cobro de venta por transferencia, tarjeta, Yape o Plin. Se registra solo
--       si el medio tiene cuenta asignada; si no, el admin lo vincula después.
--     - devolucion_cobro: devolución de un cobro que había entrado a la cuenta.
--     - pago_proveedor: pago de compra o de cuenta por pagar que no fue en efectivo.
--     - ingreso / egreso: movimientos manuales (comisiones, intereses, etc.).
-- * conciliaciones_bancarias: saldo según el extracto del banco al cierre de un mes contra
--   el saldo del sistema; una diferencia exige observación.

create table public.cuentas_bancarias (
  id uuid primary key,
  banco text not null check (length(banco) between 2 and 80),
  nombre text not null check (length(nombre) between 2 and 80),
  numero text not null check (numero ~ '^[0-9][0-9 -]{3,38}[0-9]$'),
  cci text check (cci ~ '^[0-9]{20}$'),
  moneda text not null default 'PEN' check (moneda = 'PEN'),
  saldo_inicial numeric(12,2) not null check (saldo_inicial between -9999999999.99 and 9999999999.99),
  fecha_saldo_inicial date not null,
  medios_cobro text[] not null default '{}'
    check (medios_cobro <@ array['transferencia', 'tarjeta', 'yape', 'plin']),
  activa boolean not null default true,
  motivo_desactivacion text check (motivo_desactivacion is null or length(motivo_desactivacion) between 3 and 240),
  creada timestamptz not null default now(),
  creada_por uuid not null references public.perfiles(id),
  actualizada timestamptz,
  actualizada_por uuid references public.perfiles(id),
  check (activa or motivo_desactivacion is not null)
);
create unique index cuentas_bancarias_numero on public.cuentas_bancarias (banco, numero);

create table public.movimientos_bancarios (
  id uuid primary key,
  cuenta_id uuid not null references public.cuentas_bancarias(id),
  fecha date not null,
  tipo text not null check (tipo in ('deposito_caja', 'cobro', 'devolucion_cobro', 'pago_proveedor', 'ingreso', 'egreso')),
  naturaleza text not null check (naturaleza in ('ingreso', 'egreso')),
  importe numeric(12,2) not null check (importe between 0.01 and 9999999999.99),
  concepto text not null check (length(concepto) between 3 and 200),
  operacion text check (operacion is null or length(operacion) between 1 and 100),
  caja_movimiento_id uuid unique references public.caja_movimientos(id),
  cobro_id uuid references public.ventas_taller_cobros(id),
  devolucion_cobro_id uuid references public.devoluciones_mostrador_cobros(id),
  pago_proveedor_id uuid references public.pagos_proveedor_erp(id),
  pago_cxp_id uuid references public.pagos_cxp_manual_erp(id),
  conciliado boolean not null default false,
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id),
  anulado timestamptz,
  anulado_por uuid references public.perfiles(id),
  motivo_anulacion text check (motivo_anulacion is null or length(motivo_anulacion) between 3 and 240),
  check (naturaleza = case when tipo in ('deposito_caja', 'cobro', 'ingreso') then 'ingreso' else 'egreso' end),
  check ((tipo = 'deposito_caja') = (caja_movimiento_id is not null)),
  check ((tipo = 'cobro') = (cobro_id is not null)),
  check ((tipo = 'devolucion_cobro') = (devolucion_cobro_id is not null)),
  check (tipo <> 'pago_proveedor' or num_nonnulls(pago_proveedor_id, pago_cxp_id) = 1),
  check (tipo = 'pago_proveedor' or num_nulls(pago_proveedor_id, pago_cxp_id) = 2),
  check (
    (anulado is null and anulado_por is null and motivo_anulacion is null)
    or (anulado is not null and anulado_por is not null and motivo_anulacion is not null)
  )
);
create index movimientos_bancarios_cuenta on public.movimientos_bancarios (cuenta_id, fecha desc, registrado desc);
-- Una operación de origen entra a una sola cuenta (mientras no se anule).
create unique index movimientos_bancarios_cobro on public.movimientos_bancarios (cobro_id) where cobro_id is not null and anulado is null;
create unique index movimientos_bancarios_devolucion on public.movimientos_bancarios (devolucion_cobro_id) where devolucion_cobro_id is not null and anulado is null;
create unique index movimientos_bancarios_pago on public.movimientos_bancarios (pago_proveedor_id) where pago_proveedor_id is not null and anulado is null;
create unique index movimientos_bancarios_pago_cxp on public.movimientos_bancarios (pago_cxp_id) where pago_cxp_id is not null and anulado is null;

create table public.conciliaciones_bancarias (
  id uuid primary key,
  cuenta_id uuid not null references public.cuentas_bancarias(id),
  mes date not null check (mes = date_trunc('month', mes)::date),
  saldo_extracto numeric(12,2) not null check (saldo_extracto between -9999999999.99 and 9999999999.99),
  saldo_sistema numeric(12,2) not null,
  diferencia numeric(12,2) generated always as (saldo_extracto - saldo_sistema) stored,
  observacion text check (observacion is null or length(observacion) between 3 and 240),
  registrada timestamptz not null default now(),
  registrada_por uuid not null references public.perfiles(id),
  reemplazada timestamptz,
  reemplazada_por uuid references public.perfiles(id),
  check (saldo_extracto = saldo_sistema or observacion is not null)
);
create unique index conciliaciones_bancarias_vigente on public.conciliaciones_bancarias (cuenta_id, mes) where reemplazada is null;

alter table public.cuentas_bancarias enable row level security;
alter table public.movimientos_bancarios enable row level security;
alter table public.conciliaciones_bancarias enable row level security;
revoke all on public.cuentas_bancarias, public.movimientos_bancarios, public.conciliaciones_bancarias
  from public, anon, authenticated, service_role;
grant select on public.cuentas_bancarias, public.movimientos_bancarios, public.conciliaciones_bancarias to authenticated;
-- Caja ve las cuentas para elegir dónde depositar; saldos, movimientos y conciliación, solo admin.
create policy lectura_cuentas_bancarias on public.cuentas_bancarias for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'caja'));
create policy lectura_movimientos_bancarios on public.movimientos_bancarios for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create policy lectura_conciliaciones_bancarias on public.conciliaciones_bancarias for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create trigger auditoria_cuentas_bancarias after insert or update or delete on public.cuentas_bancarias
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_movimientos_bancarios after insert or update or delete on public.movimientos_bancarios
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_conciliaciones_bancarias after insert or update or delete on public.conciliaciones_bancarias
  for each row execute function privado.registrar_auditoria();

create view public.resumen_cuentas_bancarias with (security_invoker = true) as
select c.id, c.banco, c.nombre, c.numero, c.cci, c.moneda, c.saldo_inicial, c.fecha_saldo_inicial,
  c.medios_cobro, c.activa, c.motivo_desactivacion,
  m.ingresos, m.egresos, (c.saldo_inicial + m.ingresos - m.egresos)::numeric(12,2) as saldo,
  m.cantidad as cantidad_movimientos, m.sin_conciliar
from public.cuentas_bancarias c
cross join lateral (
  select coalesce(sum(importe) filter (where naturaleza = 'ingreso'), 0)::numeric(12,2) as ingresos,
    coalesce(sum(importe) filter (where naturaleza = 'egreso'), 0)::numeric(12,2) as egresos,
    count(*) as cantidad,
    count(*) filter (where not conciliado) as sin_conciliar
  from public.movimientos_bancarios b where b.cuenta_id = c.id and b.anulado is null
) m;
revoke all on public.resumen_cuentas_bancarias from public, anon, authenticated, service_role;
grant select on public.resumen_cuentas_bancarias to authenticated;

-- Cobros y pagos que no fueron en efectivo y todavía no están en ninguna cuenta.
create view public.operaciones_banco_pendientes with (security_invoker = true) as
select 'cobro'::text as origen, c.id, (c.registrado at time zone 'America/Lima')::date as fecha,
  'ingreso'::text as naturaleza, c.importe, c.medio, c.referencia,
  'Cobro de NV-' || v.numero || ' · ' || v.cliente as concepto
from public.ventas_taller_cobros c
join public.ventas_taller v on v.id = c.venta_id
where c.medio <> 'efectivo'
  and not exists (select 1 from public.movimientos_bancarios b where b.cobro_id = c.id and b.anulado is null)
  and not exists (select 1 from public.devoluciones_mostrador_cobros d where d.cobro_id = c.id)
union all
select 'pago_compra', p.id, (p.registrado_en at time zone 'America/Lima')::date,
  'egreso', p.importe::numeric(12,2), p.medio, p.referencia,
  'Pago de OC-' || o.numero
from public.pagos_proveedor_erp p
join public.compras_erp o on o.id = p.compra_id
where p.medio <> 'efectivo'
  and not exists (select 1 from public.movimientos_bancarios b where b.pago_proveedor_id = p.id and b.anulado is null)
union all
select 'pago_cxp', p.id, (p.registrado_en at time zone 'America/Lima')::date,
  'egreso', p.importe, p.medio, p.referencia,
  'Pago de CP-' || x.numero
from public.pagos_cxp_manual_erp p
join public.cxp_manual_erp x on x.id = p.cxp_id
where p.medio <> 'efectivo'
  and not exists (select 1 from public.movimientos_bancarios b where b.pago_cxp_id = p.id and b.anulado is null);
revoke all on public.operaciones_banco_pendientes from public, anon, authenticated, service_role;
grant select on public.operaciones_banco_pendientes to authenticated;

create function privado.hoy_lima() returns date
language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Lima')::date
$$;
revoke all on function privado.hoy_lima() from public, anon, authenticated, service_role;

create function privado.importe_banco_valido(p_importe numeric) returns boolean
language sql immutable set search_path = '' as $$
  select p_importe is not null and p_importe between 0.01 and 9999999999.99 and scale(p_importe) <= 2
$$;
revoke all on function privado.importe_banco_valido(numeric) from public, anon, authenticated, service_role;

create function privado.bloquear_cuenta_bancaria(p_cuenta uuid) returns void
language sql set search_path = '' as $$
  select pg_advisory_xact_lock(hashtextextended('sefting.banco:' || p_cuenta::text, 0));
$$;
revoke all on function privado.bloquear_cuenta_bancaria(uuid) from public, anon, authenticated, service_role;

-- Alta o edición de una cuenta (solo admin). p_datos: banco, nombre, numero, cci,
-- saldo_inicial, fecha_saldo_inicial, medios_cobro, activa, motivo_desactivacion.
create function public.guardar_cuenta_bancaria(p_id uuid, p_datos jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cuenta public.cuentas_bancarias;
  v_banco text := btrim(coalesce(p_datos ->> 'banco', ''));
  v_nombre text := btrim(coalesce(p_datos ->> 'nombre', ''));
  v_numero text := btrim(coalesce(p_datos ->> 'numero', ''));
  v_cci text := nullif(btrim(coalesce(p_datos ->> 'cci', '')), '');
  v_saldo_texto text := btrim(coalesce(p_datos ->> 'saldo_inicial', ''));
  v_fecha_texto text := btrim(coalesce(p_datos ->> 'fecha_saldo_inicial', ''));
  v_activa boolean := coalesce((p_datos ->> 'activa')::boolean, true);
  v_motivo text := nullif(btrim(coalesce(p_datos ->> 'motivo_desactivacion', '')), '');
  v_saldo numeric;
  v_fecha date;
  v_medios text[];
  v_medio text;
  v_otra text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_datos is null or jsonb_typeof(p_datos) <> 'object' then
    raise exception 'Datos de la cuenta inválidos' using errcode = '22023';
  end if;
  if length(v_banco) not between 2 and 80 then
    raise exception 'Escribe el banco (de 2 a 80 caracteres)' using errcode = '22023';
  end if;
  if length(v_nombre) not between 2 and 80 then
    raise exception 'Escribe un nombre para la cuenta (de 2 a 80 caracteres)' using errcode = '22023';
  end if;
  if v_numero !~ '^[0-9][0-9 -]{3,38}[0-9]$' then
    raise exception 'El número de cuenta debe tener de 5 a 40 dígitos (puede llevar guiones o espacios)' using errcode = '22023';
  end if;
  if v_cci is not null and v_cci !~ '^[0-9]{20}$' then
    raise exception 'El CCI debe tener 20 dígitos' using errcode = '22023';
  end if;
  if v_saldo_texto !~ '^-?\d{1,10}(\.\d{1,2})?$' then
    raise exception 'El saldo inicial debe ser un importe con hasta dos decimales' using errcode = '22023';
  end if;
  v_saldo := v_saldo_texto::numeric;
  if v_fecha_texto !~ '^\d{4}-\d{2}-\d{2}$' then
    raise exception 'Indica la fecha del saldo inicial' using errcode = '22023';
  end if;
  begin
    v_fecha := v_fecha_texto::date;
  exception when others then
    raise exception 'Indica la fecha del saldo inicial' using errcode = '22023';
  end;
  if v_fecha > privado.hoy_lima() then
    raise exception 'La fecha del saldo inicial no puede ser futura' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_datos -> 'medios_cobro', '[]'::jsonb)) <> 'array' then
    raise exception 'Medios de cobro inválidos' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct m order by m), '{}') into v_medios
  from jsonb_array_elements_text(coalesce(p_datos -> 'medios_cobro', '[]'::jsonb)) m;
  if not v_medios <@ array['transferencia', 'tarjeta', 'yape', 'plin'] then
    raise exception 'Solo transferencia, tarjeta, Yape y Plin llegan a una cuenta' using errcode = '22023';
  end if;
  if not v_activa then
    if v_motivo is null or length(v_motivo) not between 3 and 240 then
      raise exception 'Escribe el motivo para desactivar la cuenta (de 3 a 240 caracteres)' using errcode = '22023';
    end if;
    v_medios := '{}';
  else
    v_motivo := null;
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sefting.cuentas_bancarias', 0));
  foreach v_medio in array v_medios loop
    select nombre into v_otra from public.cuentas_bancarias
    where activa and id <> p_id and v_medio = any(medios_cobro);
    if found then
      raise exception 'Los cobros por % ya llegan a la cuenta «%»: quítalo de esa cuenta primero', v_medio, v_otra
        using errcode = '22023';
    end if;
  end loop;
  if exists (select 1 from public.cuentas_bancarias where banco = v_banco and numero = v_numero and id <> p_id) then
    raise exception 'Ya existe una cuenta con ese banco y número' using errcode = '22023';
  end if;

  select * into v_cuenta from public.cuentas_bancarias where id = p_id for update;
  if not found then
    insert into public.cuentas_bancarias (id, banco, nombre, numero, cci, saldo_inicial, fecha_saldo_inicial,
      medios_cobro, activa, motivo_desactivacion, creada_por)
    values (p_id, v_banco, v_nombre, v_numero, v_cci, v_saldo, v_fecha, v_medios, v_activa, v_motivo, auth.uid());
    return p_id;
  end if;
  if (v_cuenta.saldo_inicial <> v_saldo or v_cuenta.fecha_saldo_inicial <> v_fecha)
    and exists (select 1 from public.movimientos_bancarios where cuenta_id = p_id) then
    raise exception 'La cuenta ya tiene movimientos: el saldo inicial y su fecha no se cambian; registra un ingreso o egreso de ajuste'
      using errcode = '22023';
  end if;
  update public.cuentas_bancarias
  set banco = v_banco, nombre = v_nombre, numero = v_numero, cci = v_cci, saldo_inicial = v_saldo,
    fecha_saldo_inicial = v_fecha, medios_cobro = v_medios, activa = v_activa,
    motivo_desactivacion = v_motivo, actualizada = now(), actualizada_por = auth.uid()
  where id = p_id;
  return p_id;
end $$;

-- Inserta un movimiento validando la cuenta y la fecha (uso interno).
create function privado.insertar_movimiento_bancario(
  p_id uuid, p_cuenta uuid, p_fecha date, p_tipo text, p_importe numeric, p_concepto text,
  p_operacion text, p_caja_movimiento uuid, p_cobro uuid, p_devolucion uuid,
  p_pago_proveedor uuid, p_pago_cxp uuid
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cuenta public.cuentas_bancarias;
begin
  perform privado.bloquear_cuenta_bancaria(p_cuenta);
  select * into v_cuenta from public.cuentas_bancarias where id = p_cuenta;
  if not found then
    raise exception 'Cuenta bancaria no encontrada' using errcode = '22023';
  end if;
  if not v_cuenta.activa then
    raise exception 'La cuenta «%» está desactivada', v_cuenta.nombre using errcode = '22023';
  end if;
  if p_fecha < v_cuenta.fecha_saldo_inicial then
    raise exception 'La fecha es anterior al saldo inicial de la cuenta (%)',
      to_char(v_cuenta.fecha_saldo_inicial, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  insert into public.movimientos_bancarios (id, cuenta_id, fecha, tipo, naturaleza, importe, concepto, operacion,
    caja_movimiento_id, cobro_id, devolucion_cobro_id, pago_proveedor_id, pago_cxp_id, registrado_por)
  values (p_id, p_cuenta, p_fecha, p_tipo,
    case when p_tipo in ('deposito_caja', 'cobro', 'ingreso') then 'ingreso' else 'egreso' end,
    p_importe, left(p_concepto, 200), nullif(btrim(coalesce(p_operacion, '')), ''),
    p_caja_movimiento, p_cobro, p_devolucion, p_pago_proveedor, p_pago_cxp, auth.uid());
  return p_id;
end $$;
revoke all on function privado.insertar_movimiento_bancario(uuid, uuid, date, text, numeric, text, text, uuid, uuid, uuid, uuid, uuid)
  from public, anon, authenticated, service_role;

-- Depósito del efectivo del turno abierto a una cuenta: retiro de caja + ingreso al banco.
create function public.depositar_caja_banco(
  p_id uuid, p_turno uuid, p_cuenta uuid, p_importe numeric, p_operacion text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_movimiento public.movimientos_bancarios;
  v_caja public.caja_movimientos;
  v_operacion text := nullif(btrim(coalesce(p_operacion, '')), '');
  v_cuenta text;
  v_caja_id uuid := gen_random_uuid();
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_turno is null or p_cuenta is null then
    raise exception 'Depósito inválido: indica el turno y la cuenta' using errcode = '22023';
  end if;
  if not privado.importe_banco_valido(p_importe) then
    raise exception 'El importe del depósito debe ser mayor que cero, con hasta dos decimales' using errcode = '22023';
  end if;
  if v_operacion is null or length(v_operacion) > 100 then
    raise exception 'Escribe el número de operación del depósito (hasta 100 caracteres)' using errcode = '22023';
  end if;

  select * into v_movimiento from public.movimientos_bancarios where id = p_id;
  if found then
    select * into v_caja from public.caja_movimientos where id = v_movimiento.caja_movimiento_id;
    if v_movimiento.tipo = 'deposito_caja' and v_movimiento.cuenta_id = p_cuenta
      and v_movimiento.importe = p_importe and v_caja.turno_id = p_turno
      and v_movimiento.registrado_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'Identificador de depósito ya utilizado' using errcode = '22023';
  end if;

  select nombre into v_cuenta from public.cuentas_bancarias where id = p_cuenta;
  if not found then
    raise exception 'Cuenta bancaria no encontrada' using errcode = '22023';
  end if;
  -- El retiro valida que el turno sea del usuario, esté abierto y tenga el efectivo.
  perform public.registrar_movimiento_caja(v_caja_id, p_turno, 'retiro', p_importe,
    left('Depósito a ' || v_cuenta || ' · op. ' || v_operacion, 200));
  perform privado.insertar_movimiento_bancario(p_id, p_cuenta, privado.hoy_lima(), 'deposito_caja', p_importe,
    'Depósito desde caja', v_operacion, v_caja_id, null, null, null, null);
  return p_id;
end $$;

-- Movimiento manual (comisión, interés, ajuste). Solo admin.
create function public.registrar_movimiento_banco(
  p_id uuid, p_cuenta uuid, p_tipo text, p_fecha date, p_importe numeric, p_concepto text, p_operacion text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_movimiento public.movimientos_bancarios;
  v_concepto text := btrim(coalesce(p_concepto, ''));
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_cuenta is null or coalesce(p_tipo, '') not in ('ingreso', 'egreso') then
    raise exception 'Movimiento bancario inválido' using errcode = '22023';
  end if;
  if not privado.importe_banco_valido(p_importe) then
    raise exception 'El importe debe ser mayor que cero, con hasta dos decimales' using errcode = '22023';
  end if;
  if length(v_concepto) not between 3 and 200 then
    raise exception 'Escribe el concepto (de 3 a 200 caracteres)' using errcode = '22023';
  end if;
  if p_fecha is null or p_fecha > privado.hoy_lima() then
    raise exception 'Indica una fecha que no sea futura' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_operacion, ''))) > 100 then
    raise exception 'El número de operación admite hasta 100 caracteres' using errcode = '22023';
  end if;
  select * into v_movimiento from public.movimientos_bancarios where id = p_id;
  if found then
    if v_movimiento.cuenta_id = p_cuenta and v_movimiento.tipo = p_tipo and v_movimiento.importe = p_importe
      and v_movimiento.fecha = p_fecha and v_movimiento.concepto = v_concepto then
      return p_id;
    end if;
    raise exception 'Identificador de movimiento ya utilizado' using errcode = '22023';
  end if;
  return privado.insertar_movimiento_bancario(p_id, p_cuenta, p_fecha, p_tipo, p_importe, v_concepto,
    p_operacion, null, null, null, null, null);
end $$;

-- Lleva a una cuenta un cobro o un pago que no fue en efectivo. Solo admin.
-- p_origen: 'cobro', 'pago_compra' o 'pago_cxp'.
create function public.vincular_operacion_banco(p_id uuid, p_cuenta uuid, p_origen text, p_origen_id uuid)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_movimiento public.movimientos_bancarios;
  v_fila public.operaciones_banco_pendientes;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_cuenta is null or p_origen_id is null
    or coalesce(p_origen, '') not in ('cobro', 'pago_compra', 'pago_cxp') then
    raise exception 'Operación inválida' using errcode = '22023';
  end if;
  select * into v_movimiento from public.movimientos_bancarios where id = p_id;
  if found then
    if v_movimiento.cuenta_id = p_cuenta and p_origen_id in (v_movimiento.cobro_id, v_movimiento.pago_proveedor_id, v_movimiento.pago_cxp_id) then
      return p_id;
    end if;
    raise exception 'Identificador de movimiento ya utilizado' using errcode = '22023';
  end if;
  select * into v_fila from public.operaciones_banco_pendientes where origen = p_origen and id = p_origen_id;
  if not found then
    raise exception 'La operación no existe, fue en efectivo o ya está en una cuenta' using errcode = '22023';
  end if;
  return privado.insertar_movimiento_bancario(p_id, p_cuenta, v_fila.fecha,
    case p_origen when 'cobro' then 'cobro' else 'pago_proveedor' end,
    v_fila.importe, v_fila.concepto, v_fila.referencia, null,
    case when p_origen = 'cobro' then p_origen_id end, null,
    case when p_origen = 'pago_compra' then p_origen_id end,
    case when p_origen = 'pago_cxp' then p_origen_id end);
end $$;

-- Anula un movimiento con motivo (no se borra). El depósito desde caja no se anula:
-- su retiro ya salió de la caja; se corrige con un ingreso de caja y un egreso bancario.
create function public.anular_movimiento_banco(p_id uuid, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_movimiento public.movimientos_bancarios;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_movimiento from public.movimientos_bancarios where id = p_id;
  if not found then
    raise exception 'Movimiento bancario no encontrado' using errcode = '22023';
  end if;
  perform privado.bloquear_cuenta_bancaria(v_movimiento.cuenta_id);
  select * into strict v_movimiento from public.movimientos_bancarios where id = p_id for update;
  if v_movimiento.anulado is not null then
    if v_movimiento.motivo_anulacion = v_motivo then return p_id; end if;
    raise exception 'El movimiento ya está anulado' using errcode = '22023';
  end if;
  if v_movimiento.tipo = 'deposito_caja' then
    raise exception 'Un depósito desde caja no se anula: registra un egreso bancario y un ingreso de caja con el motivo'
      using errcode = '22023';
  end if;
  if v_movimiento.conciliado then
    raise exception 'El movimiento está conciliado: quita la marca antes de anularlo' using errcode = '22023';
  end if;
  update public.movimientos_bancarios
  set anulado = now(), anulado_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_id;
  return p_id;
end $$;

-- Marca o desmarca un movimiento como visto en el extracto del banco.
create function public.marcar_movimiento_conciliado(p_id uuid, p_conciliado boolean) returns uuid
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_conciliado is null then
    raise exception 'Indica si el movimiento está conciliado' using errcode = '22023';
  end if;
  update public.movimientos_bancarios set conciliado = p_conciliado
  where id = p_id and anulado is null;
  if not found then
    raise exception 'Movimiento no encontrado o anulado' using errcode = '22023';
  end if;
  return p_id;
end $$;

-- Saldo del sistema al último día de un mes.
create function privado.saldo_banco_al(p_cuenta uuid, p_fecha date) returns numeric
language sql stable security definer set search_path = '' as $$
  select (c.saldo_inicial + coalesce((
    select sum(case b.naturaleza when 'ingreso' then b.importe else -b.importe end)
    from public.movimientos_bancarios b
    where b.cuenta_id = c.id and b.anulado is null and b.fecha <= p_fecha
  ), 0))::numeric(12,2)
  from public.cuentas_bancarias c where c.id = p_cuenta
$$;
revoke all on function privado.saldo_banco_al(uuid, date) from public, anon, authenticated, service_role;

-- Conciliación de un mes: el saldo del extracto contra el del sistema. Si el mes ya tenía
-- una, la anterior queda como reemplazada (no se borra).
create function public.registrar_conciliacion_banco(
  p_id uuid, p_cuenta uuid, p_mes date, p_saldo_extracto numeric, p_observacion text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cuenta public.cuentas_bancarias;
  v_conciliacion public.conciliaciones_bancarias;
  v_mes date := date_trunc('month', p_mes)::date;
  v_observacion text := nullif(btrim(coalesce(p_observacion, '')), '');
  v_saldo numeric;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_cuenta is null or p_mes is null then
    raise exception 'Indica la cuenta y el mes' using errcode = '22023';
  end if;
  if p_saldo_extracto is null or p_saldo_extracto not between -9999999999.99 and 9999999999.99
    or scale(p_saldo_extracto) > 2 then
    raise exception 'El saldo del extracto debe ser un importe con hasta dos decimales' using errcode = '22023';
  end if;
  if v_observacion is not null and length(v_observacion) not between 3 and 240 then
    raise exception 'La observación debe tener entre 3 y 240 caracteres' using errcode = '22023';
  end if;
  select * into v_conciliacion from public.conciliaciones_bancarias where id = p_id;
  if found then
    if v_conciliacion.cuenta_id = p_cuenta and v_conciliacion.mes = v_mes
      and v_conciliacion.saldo_extracto = p_saldo_extracto then
      return p_id;
    end if;
    raise exception 'Identificador de conciliación ya utilizado' using errcode = '22023';
  end if;
  perform privado.bloquear_cuenta_bancaria(p_cuenta);
  select * into v_cuenta from public.cuentas_bancarias where id = p_cuenta;
  if not found then
    raise exception 'Cuenta bancaria no encontrada' using errcode = '22023';
  end if;
  if v_mes < date_trunc('month', v_cuenta.fecha_saldo_inicial)::date then
    raise exception 'El mes es anterior al saldo inicial de la cuenta' using errcode = '22023';
  end if;
  if v_mes > date_trunc('month', privado.hoy_lima())::date then
    raise exception 'No se concilia un mes futuro' using errcode = '22023';
  end if;
  v_saldo := privado.saldo_banco_al(p_cuenta, (v_mes + interval '1 month' - interval '1 day')::date);
  if v_saldo <> p_saldo_extracto and v_observacion is null then
    raise exception 'El extracto difiere del sistema en %: escribe la observación',
      privado.texto_soles(p_saldo_extracto - v_saldo) using errcode = '22023';
  end if;
  update public.conciliaciones_bancarias
  set reemplazada = now(), reemplazada_por = auth.uid()
  where cuenta_id = p_cuenta and mes = v_mes and reemplazada is null;
  insert into public.conciliaciones_bancarias (id, cuenta_id, mes, saldo_extracto, saldo_sistema, observacion, registrada_por)
  values (p_id, p_cuenta, v_mes, p_saldo_extracto, v_saldo, v_observacion, auth.uid());
  return p_id;
end $$;

-- Un cobro por un medio con cuenta asignada entra solo a esa cuenta.
create function privado.cobro_a_banco() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_cuenta uuid;
  v_numero bigint;
begin
  if new.medio not in ('transferencia', 'tarjeta', 'yape', 'plin') then return new; end if;
  select id into v_cuenta from public.cuentas_bancarias
  where activa and new.medio = any(medios_cobro) and fecha_saldo_inicial <= privado.hoy_lima()
  limit 1;
  if not found then return new; end if;
  select numero into strict v_numero from public.ventas_taller where id = new.venta_id;
  perform privado.insertar_movimiento_bancario(gen_random_uuid(), v_cuenta, privado.hoy_lima(), 'cobro',
    new.importe, 'Cobro de NV-' || v_numero, new.referencia, null, new.id, null, null, null);
  return new;
end $$;
revoke all on function privado.cobro_a_banco() from public, anon, authenticated, service_role;
create trigger cobro_a_banco after insert on public.ventas_taller_cobros
  for each row execute function privado.cobro_a_banco();

-- Si se devuelve un cobro que había entrado a una cuenta, sale de esa misma cuenta.
create function privado.devolucion_a_banco() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_movimiento public.movimientos_bancarios;
begin
  select * into v_movimiento from public.movimientos_bancarios
  where cobro_id = new.cobro_id and anulado is null;
  if not found then return new; end if;
  insert into public.movimientos_bancarios (id, cuenta_id, fecha, tipo, naturaleza, importe, concepto, operacion,
    devolucion_cobro_id, registrado_por)
  values (gen_random_uuid(), v_movimiento.cuenta_id, greatest(privado.hoy_lima(), v_movimiento.fecha),
    'devolucion_cobro', 'egreso', new.importe, left('Devolución de ' || v_movimiento.concepto, 200),
    new.referencia, new.id, auth.uid());
  return new;
end $$;
revoke all on function privado.devolucion_a_banco() from public, anon, authenticated, service_role;
create trigger devolucion_a_banco after insert on public.devoluciones_mostrador_cobros
  for each row execute function privado.devolucion_a_banco();

revoke all on function public.guardar_cuenta_bancaria(uuid, jsonb),
  public.depositar_caja_banco(uuid, uuid, uuid, numeric, text),
  public.registrar_movimiento_banco(uuid, uuid, text, date, numeric, text, text),
  public.vincular_operacion_banco(uuid, uuid, text, uuid),
  public.anular_movimiento_banco(uuid, text),
  public.marcar_movimiento_conciliado(uuid, boolean),
  public.registrar_conciliacion_banco(uuid, uuid, date, numeric, text)
  from public, anon, service_role;
grant execute on function public.guardar_cuenta_bancaria(uuid, jsonb),
  public.depositar_caja_banco(uuid, uuid, uuid, numeric, text),
  public.registrar_movimiento_banco(uuid, uuid, text, date, numeric, text, text),
  public.vincular_operacion_banco(uuid, uuid, text, uuid),
  public.anular_movimiento_banco(uuid, text),
  public.marcar_movimiento_conciliado(uuid, boolean),
  public.registrar_conciliacion_banco(uuid, uuid, date, numeric, text)
  to authenticated;

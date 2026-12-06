-- PT-28.3 · Dólares: moneda, importe original, tipo de cambio y fuente por documento y cobro.
--   · tipos_cambio_erp guarda el tipo de cambio del día (compra y venta) y su fuente. Lo registra
--     el administrador; una corrección exige motivo y queda en auditoría.
--   · Los importes del ERP siguen en soles (moneda funcional): caja, CxC, estado de cuenta y
--     reportes no cambian. Una cotización o venta «en dólares» guarda además su moneda, el tipo
--     de cambio usado, su fuente y su total en dólares (total en soles / tipo de cambio).
--   · Una venta en dólares se cobra con registrar_cobro_moneda (en soles o en dólares) usando el
--     tipo de cambio del día del cobro: descuenta la deuda en dólares y su valor en soles al
--     tipo de cambio de la venta. La diferencia con lo recibido en soles queda en el cobro como
--     diferencia de cambio y, si es efectivo con turno abierto, como ingreso o retiro de caja.
--   · Criterio por confirmar con el contador: qué tipo de cambio usar (compra o venta, SBS o
--     SUNAT) y cómo contabilizar la diferencia de cambio. Hoy se usa el tipo «venta» del día.

create table public.tipos_cambio_erp (
  id uuid primary key default gen_random_uuid(),
  fecha date not null unique,
  compra numeric(10,4) not null check (compra > 0),
  venta numeric(10,4) not null check (venta > 0 and venta >= compra),
  fuente text not null check (fuente in ('sbs','sunat','bcrp','manual')),
  registrado timestamptz not null default now(),
  registrado_por uuid not null references public.perfiles(id),
  motivo_correccion text check (length(motivo_correccion) between 3 and 240)
);
alter table public.tipos_cambio_erp enable row level security;
revoke all on public.tipos_cambio_erp from public, anon, authenticated, service_role;
grant select on public.tipos_cambio_erp to authenticated;
create policy lectura_tipos_cambio on public.tipos_cambio_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create trigger auditoria_tipos_cambio_erp after insert or update or delete on public.tipos_cambio_erp
  for each row execute function privado.registrar_auditoria();

alter table public.cotizaciones_erp
  add column moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  add column tipo_cambio numeric(10,4) check (tipo_cambio > 0),
  add column fuente_tipo_cambio text,
  add column fecha_tipo_cambio date,
  add constraint cotizaciones_erp_moneda check (
    (moneda = 'PEN' and tipo_cambio is null and fuente_tipo_cambio is null and fecha_tipo_cambio is null)
    or (moneda = 'USD' and tipo_cambio is not null and fuente_tipo_cambio is not null and fecha_tipo_cambio is not null)
  );

alter table public.ventas_taller
  add column moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  add column tipo_cambio numeric(10,4) check (tipo_cambio > 0),
  add column fuente_tipo_cambio text,
  add column fecha_tipo_cambio date,
  add column total_moneda numeric(12,2) check (total_moneda > 0),
  add constraint ventas_taller_moneda check (
    (moneda = 'PEN' and tipo_cambio is null and fuente_tipo_cambio is null and fecha_tipo_cambio is null
      and total_moneda is null)
    or (moneda = 'USD' and tipo_cambio is not null and fuente_tipo_cambio is not null
      and fecha_tipo_cambio is not null and total_moneda is not null)
  );
create trigger auditoria_ventas_taller_moneda after update of moneda, tipo_cambio on public.ventas_taller
  for each row execute function privado.registrar_auditoria();

alter table public.ventas_taller_cobros
  add column moneda text not null default 'PEN' check (moneda in ('PEN','USD')),
  add column importe_moneda numeric(12,2) check (importe_moneda > 0),
  add column tipo_cambio numeric(10,4) check (tipo_cambio > 0),
  add column fuente_tipo_cambio text,
  add column aplicado_moneda numeric(12,2) check (aplicado_moneda > 0),
  add column recibido_pen numeric(12,2) check (recibido_pen > 0),
  add column diferencia_cambio numeric(12,2),
  add column movimiento_diferencia_id uuid unique references public.caja_movimientos(id),
  add constraint ventas_taller_cobros_moneda check (
    (moneda = 'PEN' or (importe_moneda is not null and tipo_cambio is not null and fuente_tipo_cambio is not null))
  );

-- Tipo de cambio de un día (o el último anterior si se pide «a la fecha»).
create function privado.tipo_cambio_dia(p_fecha date) returns public.tipos_cambio_erp
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.tipos_cambio_erp;
begin
  select * into v from public.tipos_cambio_erp where fecha = p_fecha;
  if not found then
    raise exception 'Registra el tipo de cambio del % antes de operar en dólares',
      to_char(p_fecha, 'DD/MM/YYYY') using errcode = '22023';
  end if;
  return v;
end $$;
revoke all on function privado.tipo_cambio_dia(date) from public, anon, authenticated, service_role;

create function public.registrar_tipo_cambio(
  p_fecha date, p_compra numeric, p_venta numeric, p_fuente text, p_motivo text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_existente public.tipos_cambio_erp;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Solo el administrador registra el tipo de cambio' using errcode = '42501';
  end if;
  if p_fecha is null or p_fecha > (now() at time zone 'America/Lima')::date or p_fecha < date '2000-01-01' then
    raise exception 'La fecha del tipo de cambio no puede ser futura' using errcode = '22023';
  end if;
  if p_compra is null or p_venta is null or p_compra not between 0.0001 and 99.9999
    or p_venta not between 0.0001 and 99.9999 or scale(p_compra) > 4 or scale(p_venta) > 4 then
    raise exception 'Escribe compra y venta con hasta 4 decimales (por ejemplo 3.7520)' using errcode = '22023';
  end if;
  if p_compra > p_venta then
    raise exception 'El tipo de cambio compra no puede ser mayor que el de venta' using errcode = '22023';
  end if;
  if coalesce(p_fuente, '') not in ('sbs','sunat','bcrp','manual') then
    raise exception 'Elige la fuente del tipo de cambio' using errcode = '22023';
  end if;
  if length(v_motivo) > 240 then
    raise exception 'El motivo admite hasta 240 caracteres' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sefting.tipo_cambio:' || p_fecha::text, 0));
  select * into v_existente from public.tipos_cambio_erp where fecha = p_fecha for update;
  if found then
    if v_existente.compra = p_compra and v_existente.venta = p_venta and v_existente.fuente = p_fuente then
      return v_existente.id;
    end if;
    if v_motivo is null or length(v_motivo) < 3 then
      raise exception 'Ya hay un tipo de cambio para ese día: escribe el motivo de la corrección' using errcode = '22023';
    end if;
    -- Los documentos ya registrados guardan su propio tipo de cambio y no cambian.
    update public.tipos_cambio_erp
    set compra = p_compra, venta = p_venta, fuente = p_fuente, motivo_correccion = v_motivo,
      registrado = now(), registrado_por = auth.uid()
    where id = v_existente.id;
    return v_existente.id;
  end if;
  insert into public.tipos_cambio_erp (fecha, compra, venta, fuente, registrado_por)
  values (p_fecha, p_compra, p_venta, p_fuente, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- Cotización en borrador expresada en dólares (o de vuelta a soles).
create function public.definir_moneda_cotizacion(p_id uuid, p_moneda text, p_fecha date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cotizacion public.cotizaciones_erp;
  v_tc public.tipos_cambio_erp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_moneda, '') not in ('PEN','USD') then
    raise exception 'Elige la moneda: soles (PEN) o dólares (USD)' using errcode = '22023';
  end if;
  select * into v_cotizacion from public.cotizaciones_erp where id = p_id for update;
  if not found then
    raise exception 'Cotización no encontrada' using errcode = '22023';
  end if;
  if v_cotizacion.estado <> 'borrador' then
    raise exception 'Solo se cambia la moneda de una cotización en borrador' using errcode = '22023';
  end if;
  if p_moneda = 'PEN' then
    update public.cotizaciones_erp
    set moneda = 'PEN', tipo_cambio = null, fuente_tipo_cambio = null, fecha_tipo_cambio = null
    where id = p_id;
    return;
  end if;
  v_tc := privado.tipo_cambio_dia(coalesce(p_fecha, (now() at time zone 'America/Lima')::date));
  update public.cotizaciones_erp
  set moneda = 'USD', tipo_cambio = v_tc.venta, fuente_tipo_cambio = v_tc.fuente, fecha_tipo_cambio = v_tc.fecha
  where id = p_id;
end $$;

-- La venta de una cotización en dólares nace en dólares con el tipo de cambio del día de la venta.
create function privado.moneda_venta_nueva() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_moneda text;
  v_tc public.tipos_cambio_erp;
begin
  if new.cotizacion_id is null or new.moneda = 'USD' then return new; end if;
  select moneda into v_moneda from public.cotizaciones_erp where id = new.cotizacion_id;
  if v_moneda is distinct from 'USD' then return new; end if;
  v_tc := privado.tipo_cambio_dia((coalesce(new.registrada, now()) at time zone 'America/Lima')::date);
  new.moneda := 'USD';
  new.tipo_cambio := v_tc.venta;
  new.fuente_tipo_cambio := v_tc.fuente;
  new.fecha_tipo_cambio := v_tc.fecha;
  new.total_moneda := round((new.subtotal + new.igv) / v_tc.venta, 2);
  return new;
end $$;
revoke all on function privado.moneda_venta_nueva() from public, anon, authenticated, service_role;
create trigger moneda_venta_nueva before insert on public.ventas_taller
  for each row execute function privado.moneda_venta_nueva();

-- Expresa en dólares (o de vuelta en soles) una venta sin cobros ni comprobante.
create function public.definir_moneda_venta(p_venta uuid, p_moneda text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_tc public.tipos_cambio_erp;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_moneda, '') not in ('PEN','USD') then
    raise exception 'Elige la moneda: soles (PEN) o dólares (USD)' using errcode = '22023';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found then
    raise exception 'Venta no encontrada' using errcode = '22023';
  end if;
  if v_venta.moneda = p_moneda then return; end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller_cobros where venta_id = p_venta) then
    raise exception 'La venta ya tiene cobros: su moneda no se puede cambiar' using errcode = '22023';
  end if;
  if exists (select 1 from public.cpe_ventas_erp where venta_id = p_venta) then
    raise exception 'La venta ya tiene comprobante electrónico: su moneda no se puede cambiar' using errcode = '22023';
  end if;
  if p_moneda = 'PEN' then
    update public.ventas_taller
    set moneda = 'PEN', tipo_cambio = null, fuente_tipo_cambio = null, fecha_tipo_cambio = null, total_moneda = null
    where id = p_venta;
    return;
  end if;
  v_tc := privado.tipo_cambio_dia((now() at time zone 'America/Lima')::date);
  update public.ventas_taller
  set moneda = 'USD', tipo_cambio = v_tc.venta, fuente_tipo_cambio = v_tc.fuente, fecha_tipo_cambio = v_tc.fecha,
    total_moneda = round(v_venta.total / v_tc.venta, 2)
  where id = p_venta;
end $$;

-- Saldo en la moneda de la venta.
create view public.resumen_moneda_ventas with (security_invoker = true) as
select v.id as venta_id, v.numero, v.cliente, v.registrada, v.moneda, v.tipo_cambio, v.fuente_tipo_cambio,
  v.fecha_tipo_cambio, v.total, v.total_moneda, v.anulada,
  coalesce(c.aplicado, 0) as cobrado_moneda,
  case when v.anulada is null then v.total_moneda - coalesce(c.aplicado, 0) else 0 end as saldo_moneda,
  coalesce(c.diferencia, 0) as diferencia_cambio
from public.ventas_taller v
left join lateral (
  select sum(k.aplicado_moneda) as aplicado, sum(k.diferencia_cambio) as diferencia
  from public.ventas_taller_cobros k where k.venta_id = v.id
) c on true
where v.moneda = 'USD';
revoke all on public.resumen_moneda_ventas from public, anon, authenticated, service_role;
grant select on public.resumen_moneda_ventas to authenticated;

-- Todo cobro de una venta en dólares lleva su equivalente en dólares. Un adelanto (en soles)
-- se convierte al tipo de cambio de la venta; el cobro normal en soles se rechaza.
create function privado.cobro_venta_en_dolares() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_aplicado numeric;
  v_cobrado numeric;
begin
  select * into v_venta from public.ventas_taller where id = new.venta_id;
  if v_venta.moneda is distinct from 'USD' then
    if new.aplicado_moneda is not null then
      raise exception 'La venta está en soles' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.aplicado_moneda is not null then return new; end if;
  if new.adelanto_id is null then
    raise exception 'La venta está en dólares: registra el cobro con su moneda y tipo de cambio' using errcode = '22023';
  end if;
  select coalesce(sum(aplicado_moneda), 0), coalesce(sum(importe), 0) into v_aplicado, v_cobrado
  from public.ventas_taller_cobros where venta_id = new.venta_id;
  new.aplicado_moneda := case when new.importe >= v_venta.total - v_cobrado
    then v_venta.total_moneda - v_aplicado
    else least(round(new.importe / v_venta.tipo_cambio, 2), v_venta.total_moneda - v_aplicado) end;
  if new.aplicado_moneda <= 0 then new.aplicado_moneda := 0.01; end if;
  return new;
end $$;
revoke all on function privado.cobro_venta_en_dolares() from public, anon, authenticated, service_role;
create trigger cobro_venta_en_dolares before insert on public.ventas_taller_cobros
  for each row execute function privado.cobro_venta_en_dolares();

create function public.registrar_cobro_moneda(
  p_id uuid, p_venta uuid, p_moneda text, p_importe numeric, p_medio text, p_referencia text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cobro public.ventas_taller_cobros;
  v_tc public.tipos_cambio_erp;
  v_referencia text := nullif(btrim(coalesce(p_referencia, '')), '');
  v_cobrado numeric;
  v_aplicado_total numeric;
  v_saldo_pen numeric;
  v_saldo_moneda numeric;
  v_aplicado numeric;
  v_importe numeric;
  v_recibido numeric;
  v_diferencia numeric;
  v_turno uuid;
  v_movimiento uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or coalesce(p_moneda, '') not in ('PEN','USD') then
    raise exception 'Elige la moneda del cobro' using errcode = '22023';
  end if;
  if p_importe is null or p_importe not between 0.01 and 9999999999.99 or scale(p_importe) > 2 then
    raise exception 'El importe debe ser mayor que cero y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera') then
    raise exception 'Elige el medio de cobro' using errcode = '22023';
  end if;
  if length(v_referencia) > 100 then
    raise exception 'La referencia admite hasta 100 caracteres' using errcode = '22023';
  end if;

  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found then
    raise exception 'Venta no encontrada' using errcode = '22023';
  end if;
  select * into v_cobro from public.ventas_taller_cobros where id = p_id;
  if found then
    if v_cobro.venta_id = p_venta and v_cobro.moneda = p_moneda and v_cobro.importe_moneda = p_importe
      and v_cobro.medio = p_medio and v_cobro.registrado_por = auth.uid()
      and v_cobro.referencia is not distinct from v_referencia then
      return p_id;
    end if;
    raise exception 'El identificador ya corresponde a otro cobro' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta está anulada' using errcode = '22023';
  end if;
  if v_venta.moneda = 'PEN' and p_moneda = 'PEN' then
    raise exception 'La venta está en soles: usa el cobro normal' using errcode = '22023';
  end if;

  v_tc := privado.tipo_cambio_dia((now() at time zone 'America/Lima')::date);
  select coalesce(sum(importe), 0), coalesce(sum(aplicado_moneda), 0) into v_cobrado, v_aplicado_total
  from public.ventas_taller_cobros where venta_id = p_venta;
  v_saldo_pen := v_venta.total - v_cobrado;
  if v_saldo_pen <= 0 then
    raise exception 'La venta no tiene saldo pendiente' using errcode = '22023';
  end if;

  if v_venta.moneda = 'PEN' then
    -- Venta en soles cobrada en dólares: se convierte con el tipo de cambio del día.
    v_importe := round(p_importe * v_tc.venta, 2);
    v_recibido := v_importe;
    v_aplicado := null;
    if v_importe > v_saldo_pen then
      raise exception 'El cobro (S/ %) excede el saldo de S/ %', to_char(v_importe, 'FM999999990.00'),
        to_char(v_saldo_pen, 'FM999999990.00') using errcode = '22023';
    end if;
  else
    v_saldo_moneda := v_venta.total_moneda - v_aplicado_total;
    if p_moneda = 'USD' then
      v_aplicado := p_importe;
      v_recibido := round(p_importe * v_tc.venta, 2);
    else
      v_aplicado := round(p_importe / v_tc.venta, 2);
      v_recibido := p_importe;
    end if;
    if v_aplicado > v_saldo_moneda then
      raise exception 'El cobro (US$ %) excede el saldo de US$ %', to_char(v_aplicado, 'FM999999990.00'),
        to_char(v_saldo_moneda, 'FM999999990.00') using errcode = '22023';
    end if;
    if v_aplicado <= 0 then
      raise exception 'El cobro es menor que un centavo de dólar' using errcode = '22023';
    end if;
    -- Valor en libros: lo que la deuda valía en soles al tipo de cambio de la venta.
    v_importe := case when v_aplicado = v_saldo_moneda then v_saldo_pen
      else least(round(v_aplicado * v_venta.tipo_cambio, 2), v_saldo_pen) end;
  end if;
  v_diferencia := v_recibido - v_importe;

  if p_medio = 'efectivo' and v_diferencia <> 0 then
    perform privado.bloquear_caja(auth.uid());
    select id into v_turno from public.caja_turnos where operador_id = auth.uid() and cerrada is null;
    if v_turno is not null then
      v_movimiento := public.registrar_movimiento_caja(gen_random_uuid(), v_turno,
        case when v_diferencia > 0 then 'ingreso' else 'retiro' end, abs(v_diferencia),
        'Diferencia de cambio NV-' || v_venta.numero);
    end if;
  end if;

  insert into public.ventas_taller_cobros (
    id, venta_id, importe, medio, referencia, registrado_por, moneda, importe_moneda, tipo_cambio,
    fuente_tipo_cambio, aplicado_moneda, recibido_pen, diferencia_cambio, movimiento_diferencia_id
  ) values (
    p_id, p_venta, v_importe, p_medio, v_referencia, auth.uid(), p_moneda, p_importe, v_tc.venta,
    v_tc.fuente, v_aplicado, v_recibido, v_diferencia, v_movimiento
  );
  return p_id;
end $$;

revoke all on function public.registrar_tipo_cambio(date, numeric, numeric, text, text),
  public.definir_moneda_cotizacion(uuid, text, date), public.definir_moneda_venta(uuid, text),
  public.registrar_cobro_moneda(uuid, uuid, text, numeric, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_tipo_cambio(date, numeric, numeric, text, text),
  public.definir_moneda_cotizacion(uuid, text, date), public.definir_moneda_venta(uuid, text),
  public.registrar_cobro_moneda(uuid, uuid, text, numeric, text, text)
  to authenticated;

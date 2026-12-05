-- PT-08.4: cuentas por pagar sin compra (servicios, alquiler) con vencimiento, y consulta del
-- último costo por proveedor y producto.
--   · La CxP manual se registra con acreedor, concepto, emisión, vencimiento y total (solo admin).
--   · Se paga como las compras (admin o caja); el efectivo con turno abierto sale de la caja.
--   · Nada se borra: una CxP sin pagos se anula con motivo.
--   · El historial de costos sale de las compras recibidas y no anuladas.

create table public.cxp_manual_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  proveedor_id uuid references public.proveedores_erp(id),
  acreedor text not null check (length(acreedor) between 2 and 120),
  concepto text not null check (length(concepto) between 3 and 240),
  documento text check (length(documento) <= 100),
  emitida date not null check (isfinite(emitida)),
  vence date not null check (isfinite(vence) and vence >= emitida),
  total numeric(12,2) not null check (total > 0),
  registrada_por uuid not null references public.perfiles(id),
  registrada timestamptz not null default now(),
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text check (length(motivo_anulacion) between 3 and 240)
);

create table public.pagos_cxp_manual_erp (
  id uuid primary key,
  cxp_id uuid not null references public.cxp_manual_erp(id),
  importe numeric(12,2) not null check (importe > 0),
  medio text not null check (medio in ('efectivo','transferencia','tarjeta','billetera')),
  referencia text check (length(referencia) <= 100),
  registrado_por uuid not null references public.perfiles(id),
  registrado_en timestamptz not null default now(),
  movimiento_caja_id uuid unique references public.caja_movimientos(id)
);

create index cxp_manual_erp_vence_idx on public.cxp_manual_erp(vence, numero);
create index pagos_cxp_manual_erp_cxp_idx on public.pagos_cxp_manual_erp(cxp_id, registrado_en desc);

alter table public.cxp_manual_erp enable row level security;
alter table public.pagos_cxp_manual_erp enable row level security;
revoke all on public.cxp_manual_erp, public.pagos_cxp_manual_erp from public, anon, authenticated, service_role;
grant select on public.cxp_manual_erp, public.pagos_cxp_manual_erp to authenticated;
create policy cxp_manual_lectura on public.cxp_manual_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create policy pagos_cxp_manual_lectura on public.pagos_cxp_manual_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_cxp_manual_erp after insert or update or delete on public.cxp_manual_erp
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_pagos_cxp_manual_erp after insert or update or delete on public.pagos_cxp_manual_erp
  for each row execute function privado.registrar_auditoria();

create view public.resumen_cxp_manual_erp with (security_invoker = true) as
select c.id, c.numero, c.proveedor_id, c.acreedor, c.concepto, c.documento, c.emitida, c.vence, c.total,
  c.registrada, c.anulada, c.motivo_anulacion,
  coalesce(p.pagado, 0)::numeric(12,2) as pagado,
  case when c.anulada is null then (c.total - coalesce(p.pagado, 0))::numeric(12,2) else 0::numeric(12,2) end as saldo
from public.cxp_manual_erp c
left join lateral (
  select sum(importe) as pagado from public.pagos_cxp_manual_erp where cxp_id = c.id
) p on true;
revoke all on public.resumen_cxp_manual_erp from public, anon, authenticated, service_role;
grant select on public.resumen_cxp_manual_erp to authenticated;

-- El efectivo pagado con un turno abierto sale de la caja del operador, como en las compras.
create function privado.aplicar_pago_cxp_manual_caja() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_turno uuid;
  v_numero bigint;
begin
  if new.medio <> 'efectivo' then return new; end if;
  perform privado.bloquear_caja(new.registrado_por);
  select id into v_turno from public.caja_turnos
  where operador_id = new.registrado_por and cerrada is null;
  if not found then return new; end if;
  select numero into strict v_numero from public.cxp_manual_erp where id = new.cxp_id;
  new.movimiento_caja_id := public.registrar_movimiento_caja(
    gen_random_uuid(), v_turno, 'retiro', new.importe, 'Pago de cuenta por pagar CP-' || v_numero
  );
  return new;
end $$;
revoke all on function privado.aplicar_pago_cxp_manual_caja() from public, anon, authenticated, service_role;
create trigger aplicar_pago_cxp_manual_caja before insert on public.pagos_cxp_manual_erp
  for each row execute function privado.aplicar_pago_cxp_manual_caja();

create function public.registrar_cxp_manual(
  p_id uuid, p_proveedor uuid, p_acreedor text, p_concepto text, p_documento text,
  p_emitida date, p_vence date, p_total numeric
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_acreedor text := nullif(btrim(coalesce(p_acreedor, '')), '');
  v_concepto text := btrim(coalesce(p_concepto, ''));
  v_documento text := nullif(btrim(coalesce(p_documento, '')), '');
  v_cxp public.cxp_manual_erp;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_proveedor is not null then
    select nombre into v_acreedor from public.proveedores_erp where id = p_proveedor;
    if not found then
      raise exception 'Proveedor no encontrado' using errcode = '22023';
    end if;
  end if;
  if p_id is null then
    raise exception 'Solicitud inválida' using errcode = '22023';
  end if;
  if coalesce(length(v_acreedor), 0) not between 2 and 120 then
    raise exception 'Escribe el acreedor (2 a 120 caracteres) o elige un proveedor' using errcode = '22023';
  end if;
  if length(v_concepto) not between 3 and 240 then
    raise exception 'Escribe el concepto (3 a 240 caracteres)' using errcode = '22023';
  end if;
  if length(v_documento) > 100 then
    raise exception 'El documento admite hasta 100 caracteres' using errcode = '22023';
  end if;
  if p_emitida is null or p_vence is null or not isfinite(p_emitida) or not isfinite(p_vence) then
    raise exception 'Indica la fecha de emisión y la de vencimiento' using errcode = '22023';
  end if;
  if p_emitida > (now() at time zone 'America/Lima')::date then
    raise exception 'La fecha de emisión no puede ser futura' using errcode = '22023';
  end if;
  if p_vence < p_emitida then
    raise exception 'El vencimiento no puede ser anterior a la emisión' using errcode = '22023';
  end if;
  if p_total is null or p_total <= 0 or p_total > 9999999999.99 or scale(p_total) > 2 then
    raise exception 'El total debe ser mayor que cero, con hasta dos decimales' using errcode = '22023';
  end if;

  select * into v_cxp from public.cxp_manual_erp where id = p_id;
  if found then
    if v_cxp.registrada_por = auth.uid() and v_cxp.proveedor_id is not distinct from p_proveedor
      and v_cxp.acreedor = v_acreedor and v_cxp.concepto = v_concepto
      and v_cxp.documento is not distinct from v_documento and v_cxp.emitida = p_emitida
      and v_cxp.vence = p_vence and v_cxp.total = p_total then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otra cuenta por pagar' using errcode = '22023';
  end if;

  insert into public.cxp_manual_erp (id, proveedor_id, acreedor, concepto, documento, emitida, vence, total, registrada_por)
  values (p_id, p_proveedor, v_acreedor, v_concepto, v_documento, p_emitida, p_vence, p_total, auth.uid());
  return p_id;
end $$;

create function public.pagar_cxp_manual(
  p_id uuid, p_cxp uuid, p_importe numeric, p_medio text, p_referencia text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cxp public.cxp_manual_erp;
  v_pago public.pagos_cxp_manual_erp;
  v_saldo numeric;
  v_referencia text := nullif(btrim(coalesce(p_referencia, '')), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_importe is null or p_importe <= 0 or p_importe > 9999999999.99 or scale(p_importe) > 2
    or coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera') or length(v_referencia) > 100 then
    raise exception 'Pago inválido: revisa el importe, el medio y la referencia' using errcode = '22023';
  end if;
  select * into v_cxp from public.cxp_manual_erp where id = p_cxp for update;
  if not found then
    raise exception 'Cuenta por pagar no encontrada' using errcode = '22023';
  end if;
  select * into v_pago from public.pagos_cxp_manual_erp where id = p_id;
  if found then
    if v_pago.cxp_id = p_cxp and v_pago.importe = p_importe and v_pago.medio = p_medio
      and v_pago.referencia is not distinct from v_referencia and v_pago.registrado_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otro pago' using errcode = '22023';
  end if;
  if v_cxp.anulada is not null then
    raise exception 'La cuenta por pagar está anulada' using errcode = '22023';
  end if;
  select v_cxp.total - coalesce(sum(importe), 0) into v_saldo
    from public.pagos_cxp_manual_erp where cxp_id = p_cxp;
  if p_importe > v_saldo then
    raise exception 'El pago excede el saldo de la cuenta' using errcode = '22023';
  end if;
  insert into public.pagos_cxp_manual_erp (id, cxp_id, importe, medio, referencia, registrado_por)
  values (p_id, p_cxp, p_importe, p_medio, v_referencia, auth.uid());
  return p_id;
end $$;

create function public.anular_cxp_manual(p_cxp uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cxp public.cxp_manual_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_cxp from public.cxp_manual_erp where id = p_cxp for update;
  if not found then
    raise exception 'Cuenta por pagar no encontrada' using errcode = '22023';
  end if;
  if v_cxp.anulada is not null then return; end if;
  if exists (select 1 from public.pagos_cxp_manual_erp where cxp_id = p_cxp) then
    raise exception 'La cuenta ya tiene pagos: no se puede anular' using errcode = '22023';
  end if;
  update public.cxp_manual_erp set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_cxp;
end $$;

-- Último costo por proveedor de cada producto pedido, según las compras recibidas y no anuladas.
create function public.historial_costos_erp(p_productos text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_productos is null or coalesce(array_length(p_productos, 1), 0) > 100 then
    raise exception 'Consulta hasta 100 productos a la vez' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'producto', x.producto, 'proveedor_id', x.proveedor_id, 'proveedor', x.proveedor_nombre,
      'costo', x.costo_unitario, 'fecha', x.recibida_en, 'compra', x.numero, 'compras', x.compras
    ) order by x.producto, x.recibida_en desc)
    from (
      select distinct on (l.producto, c.proveedor_id)
        l.producto, c.proveedor_id, c.proveedor_nombre, l.costo_unitario, c.recibida_en, c.numero,
        count(*) over (partition by l.producto, c.proveedor_id) as compras
      from public.lineas_compra_erp l
      join public.compras_erp c on c.id = l.compra_id
      where l.producto = any (p_productos) and c.recibida_en is not null and c.anulada is null
      order by l.producto, c.proveedor_id, c.recibida_en desc, c.numero desc
    ) x
  ), '[]'::jsonb);
end $$;

revoke all on function public.registrar_cxp_manual(uuid,uuid,text,text,text,date,date,numeric),
  public.pagar_cxp_manual(uuid,uuid,numeric,text,text), public.anular_cxp_manual(uuid,text),
  public.historial_costos_erp(text[])
  from public, anon, service_role;
grant execute on function public.registrar_cxp_manual(uuid,uuid,text,text,text,date,date,numeric),
  public.pagar_cxp_manual(uuid,uuid,numeric,text,text), public.anular_cxp_manual(uuid,text),
  public.historial_costos_erp(text[])
  to authenticated;

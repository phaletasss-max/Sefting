-- PT-10.4 · Yape y Plin como medios de cobro separados.
--
-- Los cobros nuevos pueden registrarse como 'yape' o 'plin', siempre con número de
-- operación (y no se acepta dos veces la misma operación del mismo medio). Los cobros
-- anteriores quedan como 'billetera' y se siguen mostrando así; la función sigue aceptando
-- 'billetera' para no romper pantallas que aún no se actualizan.
-- El resumen del turno suma cada medio por separado.

alter table public.ventas_taller_cobros drop constraint ventas_taller_cobros_medio_check;
alter table public.ventas_taller_cobros add constraint ventas_taller_cobros_medio_check
  check (medio in ('efectivo', 'tarjeta', 'transferencia', 'billetera', 'yape', 'plin'));
alter table public.ventas_taller_cobros add constraint ventas_taller_cobros_operacion_billetera
  check (medio not in ('yape', 'plin') or length(btrim(coalesce(referencia, ''))) between 3 and 100);
create index ventas_taller_cobros_operacion on public.ventas_taller_cobros (medio, upper(referencia))
  where medio in ('yape', 'plin');

-- Las devoluciones copian el medio del cobro devuelto.
alter table public.devoluciones_mostrador_cobros drop constraint devoluciones_mostrador_cobros_medio_check;
alter table public.devoluciones_mostrador_cobros add constraint devoluciones_mostrador_cobros_medio_check
  check (medio in ('efectivo', 'tarjeta', 'transferencia', 'billetera', 'yape', 'plin'));

-- Misma función que en 20261203000400_ventas_taller.sql, con Yape y Plin.
create or replace function public.registrar_cobro_taller(
  p_id uuid, p_venta uuid, p_importe numeric, p_medio text, p_referencia text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_total numeric;
  v_pagado numeric;
  v_cobro public.ventas_taller_cobros;
  v_referencia text := nullif(btrim(p_referencia), '');
  v_numero bigint;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;

  if p_id is null or p_importe is null or p_importe <= 0 or scale(p_importe) > 2
    or coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera','yape','plin')
    or length(v_referencia) > 100 then
    raise exception 'Cobro inválido' using errcode = '22023';
  end if;
  if p_medio in ('yape', 'plin') and (v_referencia is null or v_referencia !~ '^[A-Za-z0-9-]{3,40}$') then
    raise exception 'Escribe el número de operación de % (de 3 a 40 letras o números)',
      case p_medio when 'yape' then 'Yape' else 'Plin' end
      using errcode = '22023';
  end if;

  select total into strict v_total from public.ventas_taller where id = p_venta for update;
  select * into v_cobro from public.ventas_taller_cobros where id = p_id;
  if found then
    if v_cobro.venta_id = p_venta and v_cobro.importe = p_importe and v_cobro.medio = p_medio
      and v_cobro.registrado_por = auth.uid()
      and v_cobro.referencia is not distinct from v_referencia then
      return p_id;
    end if;
    raise exception 'El identificador ya corresponde a otro cobro' using errcode = '22023';
  end if;

  if p_medio in ('yape', 'plin') then
    select v.numero into v_numero
    from public.ventas_taller_cobros c join public.ventas_taller v on v.id = c.venta_id
    where c.medio = p_medio and upper(c.referencia) = upper(v_referencia)
    limit 1;
    if found then
      raise exception 'La operación % de % ya se registró en la venta NV-%',
        v_referencia, case p_medio when 'yape' then 'Yape' else 'Plin' end, v_numero
        using errcode = '22023';
    end if;
  end if;

  select coalesce(sum(importe), 0) into v_pagado from public.ventas_taller_cobros where venta_id = p_venta;
  if p_importe > v_total - v_pagado then
    raise exception 'El cobro excede el saldo' using errcode = '22023';
  end if;
  insert into public.ventas_taller_cobros (id, venta_id, importe, medio, referencia, registrado_por)
  values (p_id, p_venta, p_importe, p_medio, v_referencia, auth.uid());
  return p_id;
end $$;
revoke all on function public.registrar_cobro_taller(uuid,uuid,numeric,text,text) from public, anon, service_role;
grant execute on function public.registrar_cobro_taller(uuid,uuid,numeric,text,text) to authenticated;

-- Mismas columnas que antes (en el mismo orden) y, al final, un total por medio.
create or replace view public.resumen_turnos_caja with (security_invoker = true) as
select t.*, p.nombre as operador,
  cobros.efectivo as cobros_efectivo, cobros.otros as cobros_otros_medios,
  cobros.cantidad as cantidad_cobros,
  mov.ingresos as ingresos_efectivo, mov.retiros as retiros_efectivo,
  mov.cantidad as cantidad_movimientos,
  coalesce(t.efectivo_esperado_cierre, t.apertura + cobros.efectivo + mov.ingresos - mov.retiros) as efectivo_esperado,
  cobros.tarjeta as cobros_tarjeta, cobros.transferencia as cobros_transferencia,
  cobros.yape as cobros_yape, cobros.plin as cobros_plin, cobros.billetera as cobros_billetera
from public.caja_turnos t
join public.perfiles p on p.id = t.operador_id
cross join lateral (
  select coalesce(sum(importe) filter (where medio = 'efectivo'), 0) as efectivo,
    coalesce(sum(importe) filter (where medio <> 'efectivo'), 0) as otros,
    count(*) as cantidad,
    coalesce(sum(importe) filter (where medio = 'tarjeta'), 0) as tarjeta,
    coalesce(sum(importe) filter (where medio = 'transferencia'), 0) as transferencia,
    coalesce(sum(importe) filter (where medio = 'yape'), 0) as yape,
    coalesce(sum(importe) filter (where medio = 'plin'), 0) as plin,
    coalesce(sum(importe) filter (where medio = 'billetera'), 0) as billetera
  from public.ventas_taller_cobros c where c.turno_caja_id = t.id
) cobros
cross join lateral (
  select coalesce(sum(importe) filter (where tipo = 'ingreso'), 0) as ingresos,
    coalesce(sum(importe) filter (where tipo = 'retiro'), 0) as retiros,
    count(*) as cantidad
  from public.caja_movimientos m where m.turno_id = t.id
) mov;
revoke all on public.resumen_turnos_caja from public, anon, authenticated, service_role;
grant select on public.resumen_turnos_caja to authenticated;

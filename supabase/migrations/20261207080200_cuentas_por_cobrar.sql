-- PT-28.2 · Cuentas por cobrar por cliente y antigüedad, calculadas en la base sin límite.
--   · Una venta forma parte de la CxC a una fecha de corte si estaba registrada, no estaba
--     anulada y tenía saldo (total − cobros registrados hasta ese día, hora de Lima).
--   · Antigüedad desde la fecha de la venta: 0–30, 31–60, 61–90 y más de 90 días.
--   · Vista «demo» = todas las ventas; «ruc» = solo las fiscales (comprobante aceptado por
--     SUNAT en producción y sin nota de crédito aceptada), igual que ventas_demo_ruc_erp.
--   · Por cliente informa también su saldo a favor (adelantos disponibles a hoy).

create function public.cuentas_por_cobrar_erp(
  p_vista text, p_corte date, p_buscar text, p_tramo integer, p_limite integer, p_desde integer
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_corte date := coalesce(p_corte, v_hoy);
  v_fin timestamptz;
  v_vista text := coalesce(nullif(p_vista, ''), 'demo');
  v_buscar text := lower(btrim(coalesce(p_buscar, '')));
  v_limite integer := coalesce(p_limite, 25);
  v_desde integer := coalesce(p_desde, 0);
  v_resultado jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_vista not in ('demo','ruc') then
    raise exception 'Vista inválida: usa demo o ruc' using errcode = '22023';
  end if;
  if v_corte > v_hoy or v_corte < date '2000-01-01' then
    raise exception 'La fecha de corte no puede ser futura' using errcode = '22023';
  end if;
  if p_tramo is not null and p_tramo not between 0 and 3 then
    raise exception 'Tramo de antigüedad inválido' using errcode = '22023';
  end if;
  if v_limite not between 1 and 10000 or v_desde not between 0 and 1000000 or length(v_buscar) > 80 then
    raise exception 'Paginación o búsqueda inválida' using errcode = '22023';
  end if;
  v_fin := (v_corte + 1)::timestamp at time zone 'America/Lima';

  with base as (
    select v.id, v.numero, v.registrada, v.total, v.documento, v.placa,
      coalesce(v.cliente_mostrador_id, vi.cliente_id) as cliente_id,
      coalesce(c.nombre, v.cliente) as cliente,
      v.total - coalesce((
        select sum(k.importe) from public.ventas_taller_cobros k
        where k.venta_id = v.id and k.registrado < v_fin
      ), 0) as saldo,
      v_corte - (v.registrada at time zone 'America/Lima')::date as dias
    from public.ventas_taller v
    left join public.visitas vi on vi.id = v.visita_id
    left join public.clientes c on c.id = coalesce(v.cliente_mostrador_id, vi.cliente_id)
    where v.registrada < v_fin
      and (v.anulada is null or v.anulada >= v_fin)
      and (v_vista = 'demo' or (
        exists (select 1 from public.cpe_ventas_erp e
          where e.venta_id = v.id and e.ambiente = 'produccion' and e.estado = 'aceptado')
        and not exists (select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado')))
  ), pendientes as (
    select b.*, case when b.dias <= 30 then 0 when b.dias <= 60 then 1 when b.dias <= 90 then 2 else 3 end as tramo
    from base b where b.saldo > 0
  ), filtradas as (
    select * from pendientes p
    where (p_tramo is null or p.tramo = p_tramo)
      and (v_buscar = '' or lower(concat_ws(' ', p.cliente, p.documento, p.placa, 'NV-' || p.numero))
        like '%' || v_buscar || '%')
  ), clientes as (
    select f.cliente_id, min(f.cliente) as cliente, min(f.documento) as documento,
      jsonb_build_array(
        coalesce(sum(f.saldo) filter (where f.tramo = 0), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 1), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 2), 0),
        coalesce(sum(f.saldo) filter (where f.tramo = 3), 0)) as tramos,
      sum(f.saldo) as total, count(*) as ventas,
      coalesce((select sum(privado.disponible_adelanto(a.id)) from public.adelantos_erp a
        where f.cliente_id is not null and a.cliente_id = f.cliente_id
          and coalesce(a.destino, '') <> 'devolucion'), 0) as saldo_favor
    from filtradas f
    -- Las ventas sin cliente registrado se listan una por una.
    group by f.cliente_id, case when f.cliente_id is null then f.id end
  )
  select jsonb_build_object(
    'corte', v_corte,
    'vista', v_vista,
    'total', coalesce((select sum(saldo) from pendientes), 0),
    'cantidad_total', (select count(*) from pendientes),
    'saldos', jsonb_build_array(
      coalesce((select sum(saldo) from filtradas where tramo = 0), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 1), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 2), 0),
      coalesce((select sum(saldo) from filtradas where tramo = 3), 0)),
    'total_filtrado', coalesce((select sum(saldo) from filtradas), 0),
    'cantidad', (select count(*) from filtradas),
    'clientes', coalesce((select jsonb_agg(jsonb_build_object(
        'cliente_id', k.cliente_id, 'cliente', k.cliente, 'documento', k.documento, 'tramos', k.tramos,
        'total', k.total, 'ventas', k.ventas, 'saldo_favor', k.saldo_favor
      ) order by k.total desc, k.cliente) from clientes k), '[]'::jsonb),
    'ventas', coalesce((select jsonb_agg(to_jsonb(p) order by p.registrada, p.id) from (
        select f.id, f.numero, f.registrada, f.cliente_id, f.cliente, f.documento, f.placa, f.total, f.saldo,
          f.dias, f.tramo
        from filtradas f order by f.registrada, f.id offset v_desde limit v_limite
      ) p), '[]'::jsonb)
  ) into v_resultado;
  return v_resultado;
end $$;

revoke all on function public.cuentas_por_cobrar_erp(text, date, text, integer, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.cuentas_por_cobrar_erp(text, date, text, integer, integer, integer)
  to authenticated;

-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261210182000_conciliacion_creditos_proveedor.sql … 20261210182000_conciliacion_creditos_proveedor.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.devolver_compra_recepcion_parcial_erp(uuid,uuid,jsonb,text,text,boolean)') is not null) then
    raise exception 'Falta una migración anterior (20261210180000_devolucion_recepcion_parcial). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.conciliacion_creditos_proveedor_erp()') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261210182000_conciliacion_creditos_proveedor.sql
-- ---------------------------------------------------------------------

-- PT-08.3: conciliación por identidad de proveedor, solo lectura.
-- No se compensan deudas ni se generan pagos. Excluye compras aún no recibidas
-- y CxP manuales: no existe autorización para cruzarlas con créditos de compra.
create function public.conciliacion_creditos_proveedor_erp()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_resultado jsonb;
begin
  if auth.uid() is null or privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  with cuentas as (
    select c.proveedor_id,c.id,c.numero,c.vence,r.saldo,r.saldo_favor
    from public.resumen_cxp_erp r join public.compras_erp c on c.id=r.id
    where c.anulada is null and (r.saldo>0 or r.saldo_favor>0)
  ), grupos as (
    select c.proveedor_id,coalesce(p.nombre,'Proveedor') as proveedor,
      sum(c.saldo) as deuda,sum(c.saldo_favor) as credito,
      least(sum(c.saldo),sum(c.saldo_favor)) as posible,
      count(*) as cantidad
    from cuentas c join public.proveedores_erp p on p.id=c.proveedor_id
    group by c.proveedor_id,p.nombre having sum(c.saldo_favor)>0
  ), elegidos as (
    select * from grupos order by posible desc,proveedor,proveedor_id limit 100
  )
  select jsonb_build_object('cantidad',(select count(*) from grupos),
    'deuda',(select coalesce(sum(deuda),0) from grupos),
    'credito',(select coalesce(sum(credito),0) from grupos),
    'posible',(select coalesce(sum(posible),0) from grupos),
    'proveedores',coalesce((select jsonb_agg(jsonb_build_object(
      'id',g.proveedor_id,'proveedor',g.proveedor,'deuda',g.deuda,'credito',g.credito,
      'posible',g.posible,'cantidad',g.cantidad,
      'ordenes',coalesce((select jsonb_agg(to_jsonb(o) order by o.vence nulls last,o.numero,o.id)
        from (select c.id,c.numero,c.vence,c.saldo,c.saldo_favor from cuentas c
          where c.proveedor_id=g.proveedor_id order by c.vence nulls last,c.numero,c.id limit 50) o),'[]'::jsonb)
    ) order by g.posible desc,g.proveedor,g.proveedor_id) from elegidos g),'[]'::jsonb))
    into v_resultado;
  return v_resultado;
end $$;
revoke all on function public.conciliacion_creditos_proveedor_erp() from public,anon,authenticated,service_role;
grant execute on function public.conciliacion_creditos_proveedor_erp() to authenticated;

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
      ('20261210182000','conciliacion_creditos_proveedor');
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

-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261214190000_vistas_seguras_invocador.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $guard$
begin
  if not (to_regprocedure('public.archivo_version_firma_erp(uuid,boolean)') is not null) then
    raise exception 'Falta una migración anterior (20261211184000_archivo_version_firma_acta). Aplica primero las migraciones previas.';
  end if;
  if exists (
    select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where n.nspname='public' and c.relname='empresa_publica'
      and coalesce(c.reloptions, array[]::text[]) @> array['security_invoker=true']
  ) then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $guard$;

-- ---------------------------------------------------------------------
-- 20261214190000_vistas_seguras_invocador.sql
-- ---------------------------------------------------------------------

-- PT-18.4: vistas con permisos del invocador y RLS explícito en sus tablas fuente.
-- Evita que las vistas públicas hereden los permisos del propietario y expongan filas
-- que el rol autenticado no debería consultar directamente.

-- Las proyecciones públicas de la empresa solo pueden leer la fila de configuración
-- y las columnas destinadas a mostrarse en la web y en los documentos.
grant select (legacy_id, nombre, nombre_comercial, ruc, direccion, ciudad,
  telefono, whatsapp, email, rubro, eslogan) on public.empresa to anon;
create policy empresa_publica_anon_lectura on public.empresa
  for select to anon using (legacy_id = 'config-empresa');

-- El logo vigente es público por diseño; el historial y los metadatos internos no.
grant select (sha256, ancho, alto, contenido, vigente) on public.empresa_logos to anon;
create policy empresa_logo_publico_anon_lectura on public.empresa_logos
  for select to anon using (vigente);

-- La vista del logo se consulta con la clave pública desde los generadores de PDF.
-- Los clientes autenticados no necesitan leerla: la configuración usa empresa_erp().
revoke select on public.empresa_logo_publico from authenticated;

-- Las vistas de devoluciones necesitan consultar tablas privadas. Se otorgan únicamente
-- las columnas que proyectan y se aplican políticas por rol en las tablas fuente.
grant usage on schema privado to authenticated;
grant execute on function privado.rol_sistema() to authenticated;

grant select (id, venta_id, registrada, base_cent, igv_cent, reembolso_cent)
  on privado.devoluciones_parciales_erp to authenticated;
create policy devoluciones_parciales_vistas_lectura on privado.devoluciones_parciales_erp
  for select to authenticated
  using ((select privado.rol_sistema()) = any (array['admin','vendedor','caja']::text[]));

grant select (devolucion_id, movimiento_id, base_cent)
  on privado.devoluciones_parciales_lineas_erp to authenticated;
create policy devoluciones_parciales_lineas_admin_lectura on privado.devoluciones_parciales_lineas_erp
  for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');

grant select (id, costo_total) on public.movimientos_stock_erp to authenticated;
create policy movimientos_stock_costos_admin_lectura on public.movimientos_stock_erp
  for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');

-- En security_invoker, las políticas anteriores se aplican al consultar las vistas.
alter view public.empresa_publica set (security_invoker = true);
alter view public.empresa_logo_publico set (security_invoker = true);
-- La condición fiscal necesita consultar el estado de CPE sin entregar sus datos al
-- vendedor. Se encapsula en una función privada, con rol y sesión validados, en vez de
-- permitir que la vista invocadora lea las columnas de los comprobantes.
create function privado.venta_fiscal_erp(p_venta uuid) returns boolean
language plpgsql stable security definer set search_path = '' as $function$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin','vendedor','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_venta is null or not exists (
    select 1 from public.ventas_taller v where v.id = p_venta
  ) then
    return false;
  end if;
  return exists (
    select 1 from public.cpe_ventas_erp e
    where e.venta_id = p_venta and e.ambiente = 'produccion' and e.estado = 'aceptado'
  ) and not exists (
    select 1 from public.notas_credito_erp n
    where n.venta_id = p_venta and n.ambiente = 'produccion' and n.estado = 'aceptado'
  );
end $function$;
revoke all on function privado.venta_fiscal_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function privado.venta_fiscal_erp(uuid) to authenticated;

create or replace view public.ventas_demo_ruc_erp
with (security_barrier = true, security_invoker = true) as
select v.id, v.numero, v.cliente, v.documento, v.placa, v.visita_id, v.registrada,
  v.subtotal, v.igv, v.total,
  case when v.anulada is null
    then v.total - c.cobrado - coalesce(a.total_ajuste - a.reembolso, 0::numeric)
    else 0::numeric
  end as saldo,
  v.anulada,
  privado.venta_fiscal_erp(v.id) as fiscal,
  coalesce(a.total_ajuste, 0::numeric) as ajuste_parcial,
  v.total - coalesce(a.total_ajuste, 0::numeric) as total_neto
from public.ventas_taller v
left join public.acumulado_devolucion_erp a on a.venta_id = v.id
cross join lateral (
  select coalesce(sum(k.importe), 0::numeric) as cobrado
  from public.ventas_taller_cobros k where k.venta_id = v.id
) c
where (select privado.rol_sistema()) = any (array['admin','vendedor','caja']::text[]);
alter view public.ajustes_devolucion_parcial_erp set (security_invoker = true);
alter view public.acumulado_devolucion_erp set (security_invoker = true);
alter view public.costos_recuperados_devolucion_erp set (security_invoker = true);

-- ---------------------------------------------------------------------
-- Registro en el historial de migraciones de Supabase (si existe)
-- ---------------------------------------------------------------------
do $record$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  create temp table _migraciones_sefting (v text, n text) on commit drop;
  insert into _migraciones_sefting values ('20261214190000','vistas_seguras_invocador');
  if exists (select 1 from information_schema.columns
             where table_schema='supabase_migrations'
               and table_name='schema_migrations' and column_name='name') then
    execute 'insert into supabase_migrations.schema_migrations (version,name)
             select v,n from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version=m.v)';
  else
    execute 'insert into supabase_migrations.schema_migrations (version)
             select v from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version=m.v)';
  end if;
end $record$;

commit;

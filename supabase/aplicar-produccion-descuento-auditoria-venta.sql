-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261207102400_descuento_auditoria_venta.sql … 20261207102400_descuento_auditoria_venta.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.historial_recepciones_compra_erp(uuid)') is not null) then
    raise exception 'Falta una migración anterior (20261207102300_historial_recepciones_parciales). Aplica primero las migraciones previas.';
  end if;
  if exists(select 1 from pg_trigger where tgrelid=to_regclass('privado.autorizaciones_descuento_cotizacion') and tgname='auditoria_autorizaciones_descuento') then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207102400_descuento_auditoria_venta.sql
-- ---------------------------------------------------------------------

-- PT-29: auditoría de la solicitud y resolución, control de cambios concurrentes de referencia.
-- No reescribe límites existentes (NULL conserva la configuración histórica).
create trigger auditoria_autorizaciones_descuento after insert or update or delete
  on privado.autorizaciones_descuento_cotizacion
  for each row execute function privado.registrar_auditoria();

create or replace function privado.exigir_descuento_cotizacion() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  h jsonb;
begin
  if old.estado<>'borrador' or new.estado<>'enviada' or old.presupuesto_global then return new; end if;
  perform 1 from public.parametros_erp where unica for share;
  perform 1 from public.perfiles where id=old.vendedor_id for share;
  -- El catálogo no puede cambiar entre la huella y el envío.
  perform 1 from public.productos p where exists(select 1 from public.cotizacion_lineas_erp l where l.cotizacion_id=old.id and l.retirada_en is null and l.producto_id=p.legacy_id)
    order by p.legacy_id collate "C" for share;
  h:=privado.huella_descuento_cotizacion(old.id);
  if h is null then raise exception 'No se pudo verificar el límite de descuento' using errcode='22023'; end if;
  if (h->>'requiere')::boolean and not exists(select 1 from privado.autorizaciones_descuento_cotizacion a
    where a.cotizacion_id=old.id and a.revision=old.revision and a.estado='aprobada' and a.huella=h) then
    raise exception 'El descuento requiere autorización de administración antes de enviar' using errcode='22023';
  end if;
  return new;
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
      ('20261207102400','descuento_auditoria_venta');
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

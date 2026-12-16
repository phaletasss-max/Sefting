-- PT-20/21: recepción preliminar separada de la emisión del acta de ingreso.
--   · El registro que nace al ingresar el vehículo (km, combustible, motivo, fotos) es la recepción.
--   · El acta queda emitida cuando se registra su revisión (estado de cada punto, llaves y firmante).
--     Esa hora la fija la base en `revisada_en` y no se puede cambiar después.
--   · El acta de ingreso solo se emite con la cotización autorizada por el cliente
--     (FLUJO_TALLER_PRIORIDAD: «no emitir acta de ingreso hasta autorizar»), y solo entonces
--     se firma. El retiro sin trabajo sigue cerrando la visita sin acta de ingreso firmada.
--   · El PDF compara esa hora con la aprobación real de la cotización (`cotizaciones_erp.aprobada_en`)
--     y nunca presenta una aprobación posterior como anterior al ingreso.
-- Las actas revisadas antes de esta migración conservan `revisada_en` vacío: su hora no se conoce
-- y no se inventa.
alter table public.actas add column revisada_en timestamptz;

create function privado.fijar_revision_acta() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_autorizada boolean;
begin
  if tg_op = 'INSERT' then
    new.revisada_en := case when new.revision <> '{}'::jsonb then clock_timestamp() end;
  else
    new.revisada_en := coalesce(old.revisada_en,
      case when old.revision = '{}'::jsonb and new.revision <> '{}'::jsonb then clock_timestamp() end);
  end if;
  -- Emisión del acta de ingreso: exige la autorización vigente del cliente, con el mismo
  -- criterio que avanzar_visita usa para generar la orden. No basta visitas.estado: cancelar la
  -- OT o corregir la cotización retiran la aprobación sin que el estado lo refleje siempre.
  -- Tampoco se emite con el vehículo ya entregado o retirado.
  if new.tipo = 'ingreso' and new.revision <> '{}'::jsonb
     and (tg_op = 'INSERT' or old.revision = '{}'::jsonb) then
    select v.salida is null and v.estado in ('aprobado', 'en_proceso', 'listo')
      and exists (
        select 1 from public.cotizaciones_erp q
        where q.visita_id = v.id and q.estado in ('aprobada', 'convertida')
          and ((q.presupuesto_global and v.cotizacion_aprobada_id is null)
               or q.id = v.cotizacion_aprobada_id))
      and not exists (
        select 1 from public.ordenes_trabajo o where o.visita_id = v.id and o.estado = 'cancelado')
      into v_autorizada
    from public.visitas v where v.id = new.visita_id;
    if not coalesce(v_autorizada, false) then
      raise exception 'El acta de ingreso se emite cuando el cliente autoriza la cotización; al recibir el vehículo se registra solo la recepción'
        using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
revoke all on function privado.fijar_revision_acta() from public, anon, authenticated, service_role;

create trigger fijar_revision_acta before insert or update on public.actas
  for each row execute function privado.fijar_revision_acta();

-- La recepción preliminar no se firma como acta de ingreso.
create function privado.exigir_acta_ingreso_emitida() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.actas a
             where a.id = new.acta_id and a.tipo = 'ingreso' and a.revision = '{}'::jsonb) then
    raise exception 'El acta de ingreso se firma cuando se emite, después de la autorización del cliente'
      using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.exigir_acta_ingreso_emitida() from public, anon, authenticated, service_role;

create trigger exigir_acta_ingreso_emitida before insert on public.firmas_acta
  for each row execute function privado.exigir_acta_ingreso_emitida();

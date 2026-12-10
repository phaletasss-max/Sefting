-- PT-09.2: el historial debe usar el mismo snapshot que la ejecución.
-- Solo lectura: no activa devoluciones, no modifica cobros, stock ni caja.
create or replace function public.solicitudes_devolucion_parcial_erp(p_venta uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare
  v_ctx jsonb;
  v_error text;
  v_no_efectivo boolean;
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode='42501';
  end if;
  begin
    v_ctx:=public.contexto_devolucion_parcial_erp(p_venta);
  exception when sqlstate '22023' then
    v_error:=sqlerrm;
  end;
  select exists(select 1 from public.ventas_taller_cobros c
    where c.venta_id=p_venta and c.medio<>'efectivo') into v_no_efectivo;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'propuesta',s.propuesta,'motivo',s.motivo,'registrada',s.registrada,
      'ejecutada',d.registrada,
      'otra_ejecutada',exists(select 1 from privado.devoluciones_parciales_erp x
        where x.venta_id=s.venta_id and x.id<>s.id and x.registrada>=s.registrada),
      'motivo_bloqueo',case
        when d.id is not null then null
        when v_error is not null then v_error
        when v_ctx is distinct from s.contexto then 'La venta cambió: genera una nueva propuesta'
        when (v_ctx->>'requiere_revision_fiscal')::boolean then 'Requiere nota de crédito parcial antes de ejecutar'
        when (s.propuesta->>'reembolso')::bigint>0 and v_no_efectivo then 'Reembolso no efectivo requiere conciliación por medio de pago'
        else null end
      ) order by s.registrada desc,s.id)
    from (select * from privado.solicitudes_devolucion_parcial_erp
      where venta_id=p_venta order by registrada desc,id limit 100) s
    left join privado.devoluciones_parciales_erp d on d.id=s.id
  ),'[]'::jsonb);
end $$;
revoke all on function public.solicitudes_devolucion_parcial_erp(uuid) from public, anon, authenticated, service_role;
grant execute on function public.solicitudes_devolucion_parcial_erp(uuid) to authenticated;

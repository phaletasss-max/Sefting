alter table public.pagos_proveedor_erp
  add column movimiento_caja_id uuid unique references public.caja_movimientos(id);

create function privado.aplicar_pago_proveedor_caja() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_turno uuid;
  v_orden bigint;
begin
  if new.medio <> 'efectivo' then return new; end if;

  perform privado.bloquear_caja(new.registrado_por);
  select id into v_turno from public.caja_turnos
  where operador_id = new.registrado_por and cerrada is null;
  if not found then return new; end if;

  select numero into strict v_orden from public.compras_erp where id = new.compra_id;
  new.movimiento_caja_id := public.registrar_movimiento_caja(
    gen_random_uuid(), v_turno, 'retiro', new.importe, 'Pago a proveedor OC-' || v_orden
  );
  return new;
end $$;

revoke all on function privado.aplicar_pago_proveedor_caja() from public, anon, authenticated, service_role;
create trigger aplicar_pago_proveedor_caja before insert on public.pagos_proveedor_erp
  for each row execute function privado.aplicar_pago_proveedor_caja();

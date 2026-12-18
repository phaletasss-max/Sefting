-- PT-24.2: limpieza periódica de los contadores de intentos de los enlaces del cliente.
-- privado.intentos_enlace_cliente solo guarda el límite de 20 intentos por minuto e IP: son
-- contadores técnicos, no registros del negocio. Pasada una hora ya no limitan nada y solo
-- acumulan IP. La evidencia de las respuestas (respuestas_enlace_cliente) no se toca: su plazo
-- de conservación lo decide el negocio.
create function public.limpiar_intentos_enlace_servicio()
returns integer language plpgsql security definer set search_path = '' as $$
declare v integer;
begin
  delete from privado.intentos_enlace_cliente where ventana < clock_timestamp() - interval '1 hour';
  get diagnostics v = row_count;
  return v;
end $$;
revoke all on function public.limpiar_intentos_enlace_servicio() from public, anon, authenticated, service_role;
grant execute on function public.limpiar_intentos_enlace_servicio() to service_role;

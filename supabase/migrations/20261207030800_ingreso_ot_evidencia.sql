-- Une PT-21.1 (motivo de ingreso en la orden de trabajo) con PT-16.1/16.3 (fotos y firmas).
--   · El formulario de ingreso llama a ingresar_visita_evidencia, que creaba la visita con
--     ingresar_visita y dejaba la orden sin motivo. Ahora la crea con ingresar_visita_ot: el
--     motivo de ingreso es obligatorio y los problemas reportados quedan en la orden.
--   · Todo sigue en una transacción: si faltan fotos o una firma es inválida, no queda ni visita
--     ni orden.

create or replace function public.ingresar_visita_evidencia(p jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_visita uuid;
  v_acta uuid;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'Datos del ingreso inválidos' using errcode = '22023';
  end if;
  v_visita := public.ingresar_visita_ot(p - 'fotos' - 'firmas');
  perform privado.registrar_fotos(v_visita, 'ingreso', coalesce(p->'fotos', '[]'::jsonb), true);
  if coalesce(p->'firmas', '[]'::jsonb) <> '[]'::jsonb then
    select a.id into strict v_acta from public.actas a where a.visita_id = v_visita and a.tipo = 'ingreso';
    perform privado.registrar_firmas(v_acta, p->'firmas');
  end if;
  return v_visita;
end $$;

revoke all on function public.ingresar_visita_evidencia(jsonb) from public, anon, service_role;
grant execute on function public.ingresar_visita_evidencia(jsonb) to authenticated;

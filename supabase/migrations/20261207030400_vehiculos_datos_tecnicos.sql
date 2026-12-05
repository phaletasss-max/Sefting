-- PT-27.3 · Datos técnicos del vehículo: versión, motor, combustible y transmisión.
--   · actualizar_ficha_vehiculo corrige desde la ficha los datos técnicos y descriptivos
--     (año, color, VIN). La placa, el propietario y el kilometraje siguen sus propios flujos.
--   · registrar_vehiculo no cambia: el alta guarda los datos técnicos con esta función a
--     continuación. Los cambios quedan auditados por el trigger existente de vehiculos.

alter table public.vehiculos
  add column version text,
  add column motor text,
  add column combustible text,
  add column transmision text,
  add constraint vehiculos_datos_tecnicos check (
    (version is null or length(version) between 1 and 60)
    and (motor is null or length(motor) between 1 and 60)
    and (combustible is null or combustible in ('gasolina', 'diesel', 'glp', 'gnv', 'hibrido', 'electrico'))
    and (transmision is null or transmision in ('mecanica', 'automatica', 'cvt'))
  );

create function public.actualizar_ficha_vehiculo(p_id uuid, p jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_version text := nullif(btrim(coalesce(p->>'version', '')), '');
  v_motor text := nullif(btrim(coalesce(p->>'motor', '')), '');
  v_combustible text := nullif(btrim(coalesce(p->>'combustible', '')), '');
  v_transmision text := nullif(btrim(coalesce(p->>'transmision', '')), '');
  v_color text := nullif(btrim(coalesce(p->>'color', '')), '');
  v_vin text := nullif(upper(btrim(coalesce(p->>'vin', ''))), '');
  v_anio text := nullif(btrim(coalesce(p->>'anio', '')), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'Datos del vehículo inválidos' using errcode = '22023';
  end if;
  if not exists (select 1 from public.vehiculos where id = p_id) then
    raise exception 'Vehículo no encontrado' using errcode = '22023';
  end if;
  if length(v_version) > 60 or length(v_motor) > 60 then
    raise exception 'La versión y el motor admiten hasta 60 caracteres' using errcode = '22023';
  end if;
  if v_combustible is not null and v_combustible not in ('gasolina', 'diesel', 'glp', 'gnv', 'hibrido', 'electrico') then
    raise exception 'Combustible inválido' using errcode = '22023';
  end if;
  if v_transmision is not null and v_transmision not in ('mecanica', 'automatica', 'cvt') then
    raise exception 'Transmisión inválida' using errcode = '22023';
  end if;
  if v_anio is not null and (v_anio !~ '^[0-9]{4}$' or v_anio::int not between 1900 and 2100) then
    raise exception 'Año inválido' using errcode = '22023';
  end if;
  if length(v_color) > 40 or length(v_vin) > 40 then
    raise exception 'El color y el VIN admiten hasta 40 caracteres' using errcode = '22023';
  end if;
  update public.vehiculos set
    version = v_version, motor = v_motor, combustible = v_combustible, transmision = v_transmision,
    anio = v_anio::int, color = v_color, vin = v_vin
  where id = p_id;
end $$;

revoke all on function public.actualizar_ficha_vehiculo(uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.actualizar_ficha_vehiculo(uuid, jsonb) to authenticated;

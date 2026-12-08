-- PT-30.2 · Fotos de avance del mecánico, también sin señal.
--   · El mecánico sube fotos (no firmas) al bucket privado «evidencias» solo para vehículos de las
--     órdenes en las que está asignado, mientras la visita está aprobada, en proceso o lista.
--     Sigue sin poder leer, actualizar ni borrar objetos del bucket.
--   · registrar_fotos_avance_erp registra esas fotos como «avance» de la visita, una sola vez por
--     operación (mismo id que la cola del celular). Si la orden cambió mientras no había señal,
--     responde «conflicto» con el motivo y no registra nada. Las fotos quedan ocultas al cliente
--     hasta que administración o ventas las marquen como visibles.

create function privado.mecanico_sube_foto(p_nombre text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(privado.rol_sistema(), '') = 'mecanico'
    and p_nombre ~ '^vehiculo/[0-9a-f-]{36}/foto-[0-9a-f-]{36}\.jpg$'
    and exists (
      select 1 from public.ordenes_trabajo o join public.visitas v on v.id = o.visita_id
      where o.vehiculo_id::text = split_part(p_nombre, '/', 2)
        and v.estado in ('aprobado', 'en_proceso', 'listo')
        and privado.mecanico_de_ot(o.id)
    )
$$;
revoke all on function privado.mecanico_sube_foto(text) from public, anon, authenticated, service_role;
grant execute on function privado.mecanico_sube_foto(text) to authenticated;

create policy sefting_evidencias_subida_mecanico on storage.objects for insert to authenticated
  with check (bucket_id = 'evidencias' and (select privado.mecanico_sube_foto(name)));

alter table privado.operaciones_sin_conexion drop constraint operaciones_sin_conexion_tipo_check;
alter table privado.operaciones_sin_conexion add constraint operaciones_sin_conexion_tipo_check
  check (tipo in ('iniciar', 'pausar', 'terminar', 'nota', 'foto'));

create function public.registrar_fotos_avance_erp(p_operacion uuid, p_orden uuid, p_fotos jsonb,
  p_momento timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_previa privado.operaciones_sin_conexion;
  v_visita public.visitas;
  v_total integer;
  v_resultado text := 'aplicada';
  v_mensaje text;
begin
  if coalesce(privado.rol_sistema(), '') <> 'mecanico' then
    raise exception 'Solo el mecánico registra sus fotos de avance' using errcode = '42501';
  end if;
  if p_operacion is null or p_momento is null then
    raise exception 'Operación inválida' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_operacion::text, 0));
  select * into v_previa from privado.operaciones_sin_conexion where id = p_operacion;
  if found then
    if v_previa.mecanico_id <> auth.uid() then
      raise exception 'Operación inválida' using errcode = '22023';
    end if;
    return jsonb_build_object('resultado', 'repetida', 'mensaje', v_previa.mensaje);
  end if;

  begin
    if p_momento > clock_timestamp() + interval '5 minutes' then
      raise exception 'La hora del celular está adelantada; corrígela y vuelve a registrar' using errcode = '22023';
    end if;
    if p_momento < clock_timestamp() - interval '48 hours' then
      raise exception 'Pasaron más de 48 horas sin señal; avisa al administrador para registrarlo' using errcode = '22023';
    end if;
    if jsonb_typeof(p_fotos) is distinct from 'array' or jsonb_array_length(p_fotos) not between 1 and 5 then
      raise exception 'Registra de 1 a 5 fotos a la vez' using errcode = '22023';
    end if;
    perform 1 from public.ordenes_trabajo where id = p_orden;
    if not found or not privado.mecanico_de_ot(p_orden) then
      raise exception 'Ya no estás asignado a esta orden' using errcode = '42501';
    end if;
    select v.* into v_visita from public.visitas v join public.ordenes_trabajo o on o.visita_id = v.id
    where o.id = p_orden for update of v;
    if v_visita.estado not in ('aprobado', 'en_proceso', 'listo') then
      raise exception 'Las fotos de avance se registran mientras se trabaja el vehículo' using errcode = '22023';
    end if;
    v_total := privado.registrar_fotos(v_visita.id, 'avance', p_fotos, false);
    perform privado.registrar_evento_ot(p_orden, 'nota',
      case when v_total = 1 then '1 foto de avance registrada' else v_total || ' fotos de avance registradas' end
      || case when p_momento < clock_timestamp() - interval '2 minutes'
           then ' (tomada' || case when v_total = 1 then '' else 's' end || ' sin señal el '
             || to_char(p_momento at time zone 'America/Lima', 'DD/MM HH24:MI') || ')'
           else '' end);
  exception when sqlstate '22023' or sqlstate '42501' then
    v_resultado := 'conflicto';
    v_mensaje := left(sqlerrm, 300);
  end;

  insert into privado.operaciones_sin_conexion (id, mecanico_id, tipo, orden_id, momento, resultado, mensaje)
  values (p_operacion, auth.uid(), 'foto',
    case when exists (select 1 from public.ordenes_trabajo where id = p_orden) then p_orden end,
    p_momento, v_resultado, v_mensaje);
  return jsonb_build_object('resultado', v_resultado, 'mensaje', v_mensaje);
end $$;
revoke all on function public.registrar_fotos_avance_erp(uuid, uuid, jsonb, timestamptz)
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_fotos_avance_erp(uuid, uuid, jsonb, timestamptz) to authenticated;

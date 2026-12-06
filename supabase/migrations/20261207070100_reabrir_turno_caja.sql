-- PT-10.2 · Reabrir turno con aprobación.
--
-- Solo el administrador reabre un turno cerrado hoy (día de Lima), con motivo. El cierre
-- vigente no se borra: queda en caja_cierres marcado como reabierto (quién, cuándo y por
-- qué) y la auditoría guarda los valores anteriores del turno. Al volver a cerrar se
-- registra un cierre nuevo.

create function public.reabrir_turno_caja(p_turno uuid, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_operador uuid;
  v_turno public.caja_turnos;
  v_cierre public.caja_cierres;
  v_ahora timestamptz := clock_timestamp();
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado: solo el administrador reabre turnos de caja' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la reapertura (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  select operador_id into v_operador from public.caja_turnos where id = p_turno;
  if not found then
    raise exception 'Turno de caja no encontrado' using errcode = '22023';
  end if;
  perform privado.bloquear_caja(v_operador);
  select * into strict v_turno from public.caja_turnos where id = p_turno;

  if v_turno.cerrada is null then
    -- Reintento de la misma reapertura: devuelve el turno sin repetirla.
    select * into v_cierre from public.caja_cierres
    where turno_id = p_turno and reabierto is not null
    order by reabierto desc limit 1;
    if found and v_cierre.reabierto_por = auth.uid() and v_cierre.motivo_reapertura = v_motivo then
      return p_turno;
    end if;
    raise exception 'El turno ya está abierto' using errcode = '22023';
  end if;
  if (v_turno.cerrada at time zone 'America/Lima')::date <> (v_ahora at time zone 'America/Lima')::date then
    raise exception 'Solo se reabre un turno cerrado hoy: este se cerró el %',
      to_char(v_turno.cerrada at time zone 'America/Lima', 'DD/MM/YYYY') using errcode = '22023';
  end if;
  if exists (select 1 from public.caja_turnos where operador_id = v_operador and cerrada is null) then
    raise exception 'El operador ya tiene otro turno abierto: ciérralo antes de reabrir este' using errcode = '22023';
  end if;

  select * into v_cierre from public.caja_cierres where turno_id = p_turno and reabierto is null;
  if not found then
    -- Cierre hecho antes del arqueo por denominación: se guarda tal como estaba.
    insert into public.caja_cierres (id, turno_id, origen, cerrado, cerrado_por, efectivo_esperado, efectivo_contado)
    values (gen_random_uuid(), p_turno, 'anterior', v_turno.cerrada, v_turno.cerrada_por,
      v_turno.efectivo_esperado_cierre, v_turno.efectivo_contado)
    returning * into v_cierre;
  end if;
  update public.caja_cierres
  set reabierto = v_ahora, reabierto_por = auth.uid(), motivo_reapertura = v_motivo
  where id = v_cierre.id;
  update public.caja_turnos
  set cerrada = null, cerrada_por = null, efectivo_esperado_cierre = null, efectivo_contado = null
  where id = p_turno;
  return p_turno;
end $$;

revoke all on function public.reabrir_turno_caja(uuid, text) from public, anon, service_role;
grant execute on function public.reabrir_turno_caja(uuid, text) to authenticated;

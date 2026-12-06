-- PT-10.1 · Arqueo por denominación.
--
-- Al cerrar un turno se cuentan billetes y monedas (200, 100, 50, 20, 10 soles; 5, 2, 1,
-- 0.50, 0.20 y 0.10). La base calcula lo contado, lo compara con el efectivo esperado y,
-- si hay diferencia (faltante o sobrante), exige una explicación.
--
-- Cada cierre queda en public.caja_cierres (con su detalle en caja_cierre_denominaciones).
-- caja_turnos conserva los importes del cierre vigente para no romper la vista
-- resumen_turnos_caja ni los reportes. Si un turno se reabre (PT-10.2), su cierre queda
-- marcado como reabierto y no se borra.

create table public.caja_cierres (
  id uuid primary key,
  turno_id uuid not null references public.caja_turnos(id),
  -- denominacion: arqueo contado billete por billete; importe: cierre con el importe total
  -- (función anterior, solo sin diferencia); anterior: cierre hecho antes de esta migración.
  origen text not null check (origen in ('denominacion', 'importe', 'anterior')),
  cerrado timestamptz not null,
  cerrado_por uuid not null references public.perfiles(id),
  efectivo_esperado numeric(12,2) not null,
  efectivo_contado numeric(12,2) not null check (efectivo_contado between 0 and 9999999999.99),
  diferencia numeric(12,2) generated always as (efectivo_contado - efectivo_esperado) stored,
  explicacion text check (explicacion is null or length(explicacion) between 3 and 240),
  reabierto timestamptz,
  reabierto_por uuid references public.perfiles(id),
  motivo_reapertura text check (motivo_reapertura is null or length(motivo_reapertura) between 3 and 240),
  check (origen = 'anterior' or efectivo_contado = efectivo_esperado or explicacion is not null),
  check (
    (reabierto is null and reabierto_por is null and motivo_reapertura is null)
    or (reabierto is not null and reabierto_por is not null and motivo_reapertura is not null)
  )
);
create unique index caja_cierres_vigente on public.caja_cierres (turno_id) where reabierto is null;
create index caja_cierres_turno on public.caja_cierres (turno_id, cerrado desc);

create table public.caja_cierre_denominaciones (
  id uuid primary key default gen_random_uuid(),
  cierre_id uuid not null references public.caja_cierres(id),
  denominacion numeric(5,2) not null
    check (denominacion in (200, 100, 50, 20, 10, 5, 2, 1, 0.50, 0.20, 0.10)),
  cantidad integer not null check (cantidad between 0 and 99999999),
  importe numeric(12,2) generated always as (round(denominacion * cantidad, 2)) stored,
  unique (cierre_id, denominacion)
);

alter table public.caja_cierres enable row level security;
alter table public.caja_cierre_denominaciones enable row level security;
revoke all on public.caja_cierres, public.caja_cierre_denominaciones from public, anon, authenticated, service_role;
grant select on public.caja_cierres, public.caja_cierre_denominaciones to authenticated;
-- Se ven los cierres de los turnos que el usuario puede ver (admin: todos; caja: los suyos).
create policy lectura_cierres_caja on public.caja_cierres for select to authenticated using (
  exists (select 1 from public.caja_turnos t where t.id = turno_id)
);
create policy lectura_denominaciones_caja on public.caja_cierre_denominaciones for select to authenticated using (
  exists (select 1 from public.caja_cierres c where c.id = cierre_id)
);
create trigger auditoria_caja_cierres after insert or update or delete on public.caja_cierres
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_caja_cierre_denominaciones after insert or update or delete on public.caja_cierre_denominaciones
  for each row execute function privado.registrar_auditoria();

-- Convierte el conteo recibido ({"200": 1, "0.50": 4, ...}) en una fila por denominación.
-- Las denominaciones que no vienen cuentan 0. Rechaza claves, cantidades o repeticiones inválidas.
create function privado.conteo_denominaciones(p_conteo jsonb)
returns table (denominacion numeric, cantidad integer)
language plpgsql immutable set search_path = '' as $$
declare
  v_clave text;
  v_valor jsonb;
  v_texto text;
  v_denominacion numeric;
  v_cantidades jsonb := '{}'::jsonb;
  v_permitidas numeric[] := array[200, 100, 50, 20, 10, 5, 2, 1, 0.50, 0.20, 0.10];
begin
  if p_conteo is null or jsonb_typeof(p_conteo) <> 'object' then
    raise exception 'Registra el conteo de billetes y monedas' using errcode = '22023';
  end if;
  for v_clave, v_valor in select * from jsonb_each(p_conteo) loop
    if v_clave !~ '^\d{1,3}(\.\d{1,2})?$' or not (v_clave::numeric = any(v_permitidas)) then
      raise exception 'Denominación no válida: %', left(v_clave, 20) using errcode = '22023';
    end if;
    v_denominacion := trim_scale(v_clave::numeric);
    if v_cantidades ? v_denominacion::text then
      raise exception 'La denominación % está repetida', v_clave using errcode = '22023';
    end if;
    v_texto := case jsonb_typeof(v_valor) when 'number' then v_valor::text when 'string' then btrim(v_valor #>> '{}') else null end;
    if v_texto = '' then v_texto := '0'; end if;
    if v_texto is null or v_texto !~ '^\d{1,8}$' then
      raise exception 'La cantidad de S/ % debe ser un número entero entre 0 y 99 999 999', v_clave using errcode = '22023';
    end if;
    v_cantidades := v_cantidades || jsonb_build_object(v_denominacion::text, v_texto::integer);
  end loop;
  return query
    select d, coalesce((v_cantidades ->> trim_scale(d)::text)::integer, 0)
    from unnest(v_permitidas) d;
end $$;
revoke all on function privado.conteo_denominaciones(jsonb) from public, anon, authenticated, service_role;

create function privado.texto_soles(p_importe numeric) returns text
language sql immutable set search_path = '' as $$
  select 'S/ ' || to_char(p_importe, 'FM999G999G999G990D00')
$$;
revoke all on function privado.texto_soles(numeric) from public, anon, authenticated, service_role;

-- Cierre con arqueo por denominación. p_id identifica el cierre (reintento seguro).
create function public.cerrar_turno_caja_arqueo(
  p_id uuid, p_turno uuid, p_conteo jsonb, p_explicacion text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_operador uuid;
  v_turno public.caja_turnos;
  v_cierre public.caja_cierres;
  v_explicacion text := nullif(btrim(coalesce(p_explicacion, '')), '');
  v_esperado numeric;
  v_contado numeric;
  v_ahora timestamptz := clock_timestamp();
begin
  if v_rol not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_turno is null then
    raise exception 'Cierre inválido: falta el turno' using errcode = '22023';
  end if;
  if v_explicacion is not null and length(v_explicacion) not between 3 and 240 then
    raise exception 'La explicación debe tener entre 3 y 240 caracteres' using errcode = '22023';
  end if;
  select coalesce(sum(round(c.denominacion * c.cantidad, 2)), 0) into v_contado
  from privado.conteo_denominaciones(p_conteo) c;
  if v_contado > 9999999999.99 then
    raise exception 'El efectivo contado supera el máximo permitido' using errcode = '22023';
  end if;

  select operador_id into v_operador from public.caja_turnos
  where id = p_turno and (v_rol = 'admin' or operador_id = auth.uid());
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.bloquear_caja(v_operador);

  select * into v_cierre from public.caja_cierres where id = p_id;
  if found then
    if v_cierre.turno_id = p_turno and v_cierre.efectivo_contado = v_contado
      and v_cierre.cerrado_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'Identificador de cierre ya utilizado' using errcode = '22023';
  end if;
  select * into strict v_turno from public.caja_turnos where id = p_turno;
  if v_turno.cerrada is not null then
    raise exception 'El turno ya está cerrado' using errcode = '22023';
  end if;

  select efectivo_esperado into strict v_esperado from public.resumen_turnos_caja where id = p_turno;
  if v_contado <> v_esperado and v_explicacion is null then
    raise exception 'Hay % de % entre lo contado (%) y lo esperado (%): escribe la explicación',
      case when v_contado < v_esperado then 'un faltante' else 'un sobrante' end,
      privado.texto_soles(abs(v_contado - v_esperado)), privado.texto_soles(v_contado),
      privado.texto_soles(v_esperado)
      using errcode = '22023';
  end if;

  insert into public.caja_cierres (id, turno_id, origen, cerrado, cerrado_por, efectivo_esperado, efectivo_contado, explicacion)
  values (p_id, p_turno, 'denominacion', v_ahora, auth.uid(), v_esperado, v_contado, v_explicacion);
  insert into public.caja_cierre_denominaciones (cierre_id, denominacion, cantidad)
  select p_id, c.denominacion, c.cantidad from privado.conteo_denominaciones(p_conteo) c;
  update public.caja_turnos
  set cerrada = v_ahora, cerrada_por = auth.uid(),
    efectivo_esperado_cierre = v_esperado, efectivo_contado = v_contado
  where id = p_turno;
  return p_id;
end $$;

-- Se conserva el cierre por importe total (mismos parámetros y reintento seguro), pero ya no
-- acepta una diferencia sin explicación: para eso está el arqueo por denominación.
create or replace function public.cerrar_turno_caja(p_turno uuid, p_efectivo_contado numeric) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_operador uuid;
  v_turno public.caja_turnos;
  v_esperado numeric;
  v_ahora timestamptz := clock_timestamp();
begin
  if v_rol not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_efectivo_contado is null or p_efectivo_contado not between 0 and 9999999999.99 or scale(p_efectivo_contado) > 2 then
    raise exception 'Efectivo contado inválido' using errcode = '22023';
  end if;

  select operador_id into v_operador from public.caja_turnos
  where id = p_turno and (v_rol = 'admin' or operador_id = auth.uid());
  if not found then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  perform privado.bloquear_caja(v_operador);
  select * into strict v_turno from public.caja_turnos where id = p_turno;
  if v_turno.cerrada is not null then
    if v_turno.efectivo_contado = p_efectivo_contado then return p_turno; end if;
    raise exception 'El turno ya está cerrado' using errcode = '22023';
  end if;

  select efectivo_esperado into strict v_esperado from public.resumen_turnos_caja where id = p_turno;
  if p_efectivo_contado <> v_esperado then
    raise exception 'Hay una diferencia de % con lo esperado: cierra con el arqueo por denominación y explica la diferencia',
      privado.texto_soles(abs(p_efectivo_contado - v_esperado))
      using errcode = '22023';
  end if;
  insert into public.caja_cierres (id, turno_id, origen, cerrado, cerrado_por, efectivo_esperado, efectivo_contado)
  values (gen_random_uuid(), p_turno, 'importe', v_ahora, auth.uid(), v_esperado, p_efectivo_contado);
  update public.caja_turnos
  set cerrada = v_ahora, cerrada_por = auth.uid(),
    efectivo_esperado_cierre = v_esperado, efectivo_contado = p_efectivo_contado
  where id = p_turno;
  return p_turno;
end $$;

revoke all on function public.cerrar_turno_caja_arqueo(uuid, uuid, jsonb, text),
  public.cerrar_turno_caja(uuid, numeric) from public, anon, service_role;
grant execute on function public.cerrar_turno_caja_arqueo(uuid, uuid, jsonb, text),
  public.cerrar_turno_caja(uuid, numeric) to authenticated;

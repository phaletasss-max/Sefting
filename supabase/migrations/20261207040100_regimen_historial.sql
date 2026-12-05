-- PT-32.1 · Historial del régimen tributario y parámetros tributarios por año.
--   · regimen_empresa_historial: qué régimen rige desde cada mes. Los reportes usan el régimen
--     del periodo consultado, no el actual. Un registro equivocado se anula con motivo.
--   · parametros_tributarios: UIT del año y topes de cada régimen, con su fuente y fecha. Ningún
--     valor se escribe en el código: los carga administración y se usan solo cuando el contador
--     los confirma. Cambiar un valor crea una fila nueva y deja la anterior como reemplazada.
--   · empresa.regimen_tributario queda como copia del régimen vigente hoy.
--   · Reemplaza public.actualizar_regimen_tributario(text): ya no cambia el régimen sin fecha,
--     motivo ni confirmación; responde con la guía para registrar el cambio en el historial.

create table public.regimen_empresa_historial (
  id uuid primary key default gen_random_uuid(),
  desde date not null check (desde between date '2000-01-01' and date '2100-12-01' and extract(day from desde) = 1),
  regimen text not null check (regimen in ('NRUS', 'RER', 'RMT', 'GENERAL')),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  registrado_por uuid references public.perfiles(id),
  registrado timestamptz not null default now(),
  anulado timestamptz,
  anulado_por uuid references public.perfiles(id),
  motivo_anulacion text,
  constraint regimen_historial_anulacion check (
    (anulado is null and anulado_por is null and motivo_anulacion is null)
    or (anulado is not null and anulado_por is not null and length(btrim(motivo_anulacion)) between 3 and 240)
  )
);
create unique index regimen_empresa_historial_desde on public.regimen_empresa_historial (desde)
  where anulado is null;

create table public.parametros_tributarios (
  id uuid primary key default gen_random_uuid(),
  anio integer not null check (anio between 2000 and 2100),
  regimen text check (regimen in ('NRUS', 'RER', 'RMT', 'GENERAL')),
  clave text not null check (clave in (
    'uit', 'tope_ingresos_mes', 'tope_ingresos_anio', 'tope_compras_mes', 'tope_compras_anio'
  )),
  valor numeric(12,2) not null check (valor > 0),
  unidad text not null check (unidad in ('soles', 'uit')),
  fuente text not null check (length(btrim(fuente)) between 3 and 300),
  fecha_fuente date not null check (fecha_fuente between date '2000-01-01' and date '2100-12-31'),
  registrado_por uuid not null references public.perfiles(id),
  registrado timestamptz not null default now(),
  confirmado_contador text,
  confirmado timestamptz,
  confirmado_por uuid references public.perfiles(id),
  reemplazado timestamptz,
  reemplazado_por uuid references public.perfiles(id),
  motivo_baja text,
  constraint parametros_tributarios_uit check ((clave = 'uit') = (regimen is null) and (clave <> 'uit' or unidad = 'soles')),
  constraint parametros_tributarios_confirmacion check (
    (confirmado is null and confirmado_por is null and confirmado_contador is null)
    or (confirmado is not null and confirmado_por is not null
      and length(btrim(confirmado_contador)) between 3 and 120)
  ),
  constraint parametros_tributarios_baja check (
    (reemplazado is null and reemplazado_por is null and motivo_baja is null)
    or (reemplazado is not null and reemplazado_por is not null and length(btrim(motivo_baja)) between 3 and 240)
  )
);
create unique index parametros_tributarios_vigente on public.parametros_tributarios (anio, coalesce(regimen, ''), clave)
  where reemplazado is null;

do $$
declare tabla text;
begin
  foreach tabla in array array['regimen_empresa_historial', 'parametros_tributarios'] loop
    execute format('alter table public.%I enable row level security', tabla);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', tabla);
    execute format('grant select on public.%I to authenticated', tabla);
    execute format('create policy lectura_admin on public.%I for select to authenticated using ((select privado.rol_sistema()) = ''admin'')', tabla);
    execute format('create trigger auditoria_%s after insert or update or delete on public.%I for each row execute function privado.registrar_auditoria()', tabla, tabla);
  end loop;
end $$;

-- El régimen que ya estaba guardado pasa al historial desde el 1 de enero del año en curso.
-- El contador debe confirmar desde cuándo rige y, si corresponde, registrar el periodo anterior.
insert into public.regimen_empresa_historial (desde, regimen, motivo)
select date_trunc('year', now() at time zone 'America/Lima')::date, e.regimen_tributario,
  'Régimen registrado antes del historial: confirma con el contador desde cuándo rige'
from public.empresa e
where e.legacy_id = 'config-empresa' and e.regimen_tributario is not null;

create function privado.regimen_en(p_fecha date) returns text
language sql stable security definer set search_path = '' as $$
  select h.regimen from public.regimen_empresa_historial h
  where h.anulado is null and h.desde <= p_fecha
  order by h.desde desc limit 1;
$$;

create function privado.regimen_vigente() returns text
language sql stable security definer set search_path = '' as $$
  select privado.regimen_en((now() at time zone 'America/Lima')::date);
$$;

create function privado.sincronizar_regimen_empresa() returns void
language sql security definer set search_path = '' as $$
  update public.empresa set regimen_tributario = privado.regimen_vigente()
  where legacy_id = 'config-empresa' and regimen_tributario is distinct from privado.regimen_vigente();
$$;

-- Valor confirmado de un parámetro, en soles. Un valor en UIT se multiplica por la UIT confirmada
-- del mismo año; sin UIT confirmada devuelve null.
create function privado.parametro_tributario(p_anio integer, p_regimen text, p_clave text) returns numeric
language sql stable security definer set search_path = '' as $$
  select case p.unidad
    when 'soles' then p.valor
    else p.valor * (
      select u.valor from public.parametros_tributarios u
      where u.anio = p_anio and u.clave = 'uit' and u.reemplazado is null and u.confirmado is not null
    )
  end
  from public.parametros_tributarios p
  where p.anio = p_anio and p.clave = p_clave and p.regimen is not distinct from p_regimen
    and p.reemplazado is null and p.confirmado is not null;
$$;

revoke all on function privado.regimen_en(date), privado.regimen_vigente(),
  privado.sincronizar_regimen_empresa(), privado.parametro_tributario(integer, text, text)
  from public, anon, authenticated, service_role;

-- Cambio de régimen: pide confirmación explícita y una fecha de inicio (primer día de un mes).
create function public.cambiar_regimen_tributario(
  p_regimen text, p_desde date, p_motivo text, p_confirmado boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_existente public.regimen_empresa_historial;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_regimen, '') not in ('NRUS', 'RER', 'RMT', 'GENERAL') then
    raise exception 'Elige un régimen válido' using errcode = '22023';
  end if;
  if p_desde is null or p_desde < date '2000-01-01' or extract(day from p_desde) <> 1 then
    raise exception 'La fecha de inicio debe ser el primer día de un mes' using errcode = '22023';
  end if;
  if p_desde > v_hoy then
    raise exception 'La fecha de inicio no puede ser futura: registra el cambio cuando entre en vigencia' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del cambio (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  if p_confirmado is not true then
    raise exception 'Confirma el cambio de régimen: afecta los comprobantes que se pueden emitir' using errcode = '22023';
  end if;
  if not exists (select 1 from public.empresa where legacy_id = 'config-empresa') then
    raise exception 'Primero registra los datos de la empresa' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sefting.regimen', 0));
  select * into v_existente from public.regimen_empresa_historial where desde = p_desde and anulado is null;
  if found then
    if v_existente.regimen = p_regimen then return v_existente.id; end if;
    raise exception 'Ya hay un régimen registrado desde esa fecha: anúlalo antes de registrar otro' using errcode = '22023';
  end if;
  if privado.regimen_en(p_desde) is not distinct from p_regimen then
    raise exception 'La empresa ya está en ese régimen en esa fecha' using errcode = '22023';
  end if;

  insert into public.regimen_empresa_historial (desde, regimen, motivo, registrado_por)
  values (p_desde, p_regimen, v_motivo, auth.uid()) returning id into v_id;
  perform privado.sincronizar_regimen_empresa();
  return v_id;
end $$;

create function public.anular_regimen_historial(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fila public.regimen_empresa_historial;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('sefting.regimen', 0));
  select * into v_fila from public.regimen_empresa_historial where id = p_id for update;
  if not found then
    raise exception 'Registro de régimen no encontrado' using errcode = '22023';
  end if;
  if v_fila.anulado is not null then return; end if;
  update public.regimen_empresa_historial
  set anulado = now(), anulado_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_id;
  perform privado.sincronizar_regimen_empresa();
end $$;

-- El selector anterior cambiaba el régimen sin fecha ni historial. Ahora se rechaza con una guía.
create or replace function public.actualizar_regimen_tributario(p_regimen text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_regimen, '') not in ('NRUS', 'RER', 'RMT', 'GENERAL') then
    raise exception 'Régimen inválido' using errcode = '22023';
  end if;
  raise exception 'Registra el cambio en Régimen tributario, con su fecha de inicio y motivo' using errcode = '22023';
end $$;

-- Régimen de un periodo (AAAA-MM): el que regía el primer día del mes.
create function public.regimen_periodo_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inicio date;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_periodo, '') !~ '^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$' then
    raise exception 'Periodo inválido: usa el formato AAAA-MM' using errcode = '22023';
  end if;
  v_inicio := to_date(p_periodo || '-01', 'YYYY-MM-DD');
  return jsonb_build_object(
    'periodo', p_periodo,
    'regimen', privado.regimen_en(v_inicio),
    'vigente', privado.regimen_vigente()
  );
end $$;

create function public.guardar_parametro_tributario(
  p_anio integer, p_regimen text, p_clave text, p_valor numeric, p_unidad text,
  p_fuente text, p_fecha_fuente date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_regimen text := nullif(btrim(coalesce(p_regimen, '')), '');
  v_fuente text := btrim(coalesce(p_fuente, ''));
  v_actual public.parametros_tributarios;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_anio is null or p_anio not between 2000 and 2100 then
    raise exception 'Año inválido' using errcode = '22023';
  end if;
  if coalesce(p_clave, '') not in ('uit', 'tope_ingresos_mes', 'tope_ingresos_anio', 'tope_compras_mes', 'tope_compras_anio') then
    raise exception 'Parámetro inválido' using errcode = '22023';
  end if;
  if (p_clave = 'uit') <> (v_regimen is null)
    or (v_regimen is not null and v_regimen not in ('NRUS', 'RER', 'RMT', 'GENERAL')) then
    raise exception 'La UIT no lleva régimen; cada tope debe indicar su régimen' using errcode = '22023';
  end if;
  if coalesce(p_unidad, '') not in ('soles', 'uit') or (p_clave = 'uit' and p_unidad <> 'soles') then
    raise exception 'Unidad inválida: la UIT se registra en soles y los topes en soles o en UIT' using errcode = '22023';
  end if;
  if p_valor is null or p_valor <= 0 or p_valor > 9999999999.99 or scale(p_valor) > 2 then
    raise exception 'El valor debe ser positivo y tener hasta dos decimales' using errcode = '22023';
  end if;
  if length(v_fuente) not between 3 and 300 then
    raise exception 'Indica la fuente del valor (norma, resolución o indicación del contador)' using errcode = '22023';
  end if;
  if p_fecha_fuente is null or p_fecha_fuente not between date '2000-01-01' and (now() at time zone 'America/Lima')::date then
    raise exception 'La fecha de la fuente no puede ser futura' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('sefting.parametros:' || p_anio || ':' || coalesce(v_regimen, '') || ':' || p_clave, 0));
  select * into v_actual from public.parametros_tributarios
  where anio = p_anio and regimen is not distinct from v_regimen and clave = p_clave and reemplazado is null
  for update;
  if found then
    if v_actual.valor = p_valor and v_actual.unidad = p_unidad and v_actual.fuente = v_fuente
      and v_actual.fecha_fuente = p_fecha_fuente then
      return v_actual.id;
    end if;
    update public.parametros_tributarios
    set reemplazado = now(), reemplazado_por = auth.uid(), motivo_baja = 'Reemplazado por un valor nuevo'
    where id = v_actual.id;
  end if;
  insert into public.parametros_tributarios (anio, regimen, clave, valor, unidad, fuente, fecha_fuente, registrado_por)
  values (p_anio, v_regimen, p_clave, p_valor, p_unidad, v_fuente, p_fecha_fuente, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.confirmar_parametro_tributario(p_id uuid, p_contador text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_contador text := btrim(coalesce(p_contador, ''));
  v_fila public.parametros_tributarios;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_contador) not between 3 and 120 then
    raise exception 'Escribe el nombre del contador que confirmó el valor' using errcode = '22023';
  end if;
  select * into v_fila from public.parametros_tributarios where id = p_id for update;
  if not found or v_fila.reemplazado is not null then
    raise exception 'El parámetro no existe o ya fue reemplazado' using errcode = '22023';
  end if;
  if v_fila.confirmado is not null then return; end if;
  update public.parametros_tributarios
  set confirmado = now(), confirmado_por = auth.uid(), confirmado_contador = v_contador
  where id = p_id;
end $$;

create function public.retirar_parametro_tributario(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fila public.parametros_tributarios;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo para retirar el parámetro (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_fila from public.parametros_tributarios where id = p_id for update;
  if not found then
    raise exception 'Parámetro no encontrado' using errcode = '22023';
  end if;
  if v_fila.reemplazado is not null then return; end if;
  update public.parametros_tributarios
  set reemplazado = now(), reemplazado_por = auth.uid(), motivo_baja = v_motivo
  where id = p_id;
end $$;

revoke all on function public.cambiar_regimen_tributario(text, date, text, boolean),
  public.anular_regimen_historial(uuid, text), public.regimen_periodo_erp(text),
  public.guardar_parametro_tributario(integer, text, text, numeric, text, text, date),
  public.confirmar_parametro_tributario(uuid, text), public.retirar_parametro_tributario(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.cambiar_regimen_tributario(text, date, text, boolean),
  public.anular_regimen_historial(uuid, text), public.regimen_periodo_erp(text),
  public.guardar_parametro_tributario(integer, text, text, numeric, text, text, date),
  public.confirmar_parametro_tributario(uuid, text), public.retirar_parametro_tributario(uuid, text)
  to authenticated;

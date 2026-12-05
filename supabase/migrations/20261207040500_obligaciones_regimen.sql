-- PT-32.5 · Obligaciones del régimen.
--   · obligaciones_regimen: qué registros y libros corresponden según el régimen y el rango de
--     ingresos del año (en soles o en UIT). La carga administración, la confirma el contador y
--     nada se escribe en el código. Un cambio crea una fila nueva y la anterior queda retirada.
--   · enlace_reporte: ruta de la exportación disponible en el ERP (empieza con /sistema/); si es
--     nula, la obligación la lleva el contador fuera del ERP.
--   · obligaciones_empresa_erp(anio): las obligaciones confirmadas del régimen vigente que
--     corresponden a los ingresos del año (base sin IGV de las ventas vigentes).

create table public.obligaciones_regimen (
  id uuid primary key default gen_random_uuid(),
  regimen text not null check (regimen in ('NRUS', 'RER', 'RMT', 'GENERAL')),
  desde_ingresos numeric(12,2) not null default 0 check (desde_ingresos >= 0),
  hasta_ingresos numeric(12,2) check (hasta_ingresos is null or hasta_ingresos > desde_ingresos),
  unidad text not null default 'soles' check (unidad in ('soles', 'uit')),
  obligacion text not null check (length(btrim(obligacion)) between 3 and 200),
  enlace_reporte text check (enlace_reporte ~ '^/sistema/[a-z0-9/_?=&.-]{1,150}$'),
  fuente text not null check (length(btrim(fuente)) between 3 and 300),
  registrado_por uuid not null references public.perfiles(id),
  registrado timestamptz not null default now(),
  confirmado_contador text,
  confirmado timestamptz,
  confirmado_por uuid references public.perfiles(id),
  retirado timestamptz,
  retirado_por uuid references public.perfiles(id),
  motivo_retiro text,
  constraint obligaciones_regimen_confirmacion check (
    (confirmado is null and confirmado_por is null and confirmado_contador is null)
    or (confirmado is not null and confirmado_por is not null
      and length(btrim(confirmado_contador)) between 3 and 120)
  ),
  constraint obligaciones_regimen_retiro check (
    (retirado is null and retirado_por is null and motivo_retiro is null)
    or (retirado is not null and retirado_por is not null and length(btrim(motivo_retiro)) between 3 and 240)
  )
);

alter table public.obligaciones_regimen enable row level security;
revoke all on public.obligaciones_regimen from public, anon, authenticated, service_role;
grant select on public.obligaciones_regimen to authenticated;
create policy lectura_admin on public.obligaciones_regimen for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create trigger auditoria_obligaciones_regimen after insert or update or delete on public.obligaciones_regimen
  for each row execute function privado.registrar_auditoria();

create function public.guardar_obligacion_regimen(
  p_id uuid, p_regimen text, p_desde numeric, p_hasta numeric, p_unidad text,
  p_obligacion text, p_enlace text, p_fuente text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_obligacion text := btrim(coalesce(p_obligacion, ''));
  v_fuente text := btrim(coalesce(p_fuente, ''));
  v_enlace text := nullif(btrim(coalesce(p_enlace, '')), '');
  v_desde numeric := coalesce(p_desde, 0);
  v_anterior public.obligaciones_regimen;
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_regimen, '') not in ('NRUS', 'RER', 'RMT', 'GENERAL') then
    raise exception 'Elige un régimen válido' using errcode = '22023';
  end if;
  if coalesce(p_unidad, '') not in ('soles', 'uit') then
    raise exception 'Unidad inválida: usa soles o UIT' using errcode = '22023';
  end if;
  if v_desde < 0 or scale(v_desde) > 2 or v_desde > 9999999999.99
    or (p_hasta is not null and (p_hasta <= v_desde or scale(p_hasta) > 2 or p_hasta > 9999999999.99)) then
    raise exception 'Revisa el rango de ingresos: «hasta» debe ser mayor que «desde»' using errcode = '22023';
  end if;
  if length(v_obligacion) not between 3 and 200 then
    raise exception 'Describe la obligación (de 3 a 200 caracteres)' using errcode = '22023';
  end if;
  if v_enlace is not null and v_enlace !~ '^/sistema/[a-z0-9/_?=&.-]{1,150}$' then
    raise exception 'El enlace debe ser una ruta del sistema que empiece con /sistema/' using errcode = '22023';
  end if;
  if length(v_fuente) not between 3 and 300 then
    raise exception 'Indica la fuente (norma o indicación del contador)' using errcode = '22023';
  end if;

  -- p_id es la obligación que se corrige: queda retirada y nace la nueva, pendiente de confirmar.
  if p_id is not null then
    select * into v_anterior from public.obligaciones_regimen where id = p_id for update;
    if not found or v_anterior.retirado is not null then
      raise exception 'La obligación no existe o ya fue retirada' using errcode = '22023';
    end if;
    update public.obligaciones_regimen
    set retirado = now(), retirado_por = auth.uid(), motivo_retiro = 'Reemplazada por una versión corregida'
    where id = p_id;
  end if;
  insert into public.obligaciones_regimen
    (regimen, desde_ingresos, hasta_ingresos, unidad, obligacion, enlace_reporte, fuente, registrado_por)
  values (p_regimen, v_desde, p_hasta, p_unidad, v_obligacion, v_enlace, v_fuente, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.confirmar_obligacion_regimen(p_id uuid, p_contador text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_contador text := btrim(coalesce(p_contador, ''));
  v_fila public.obligaciones_regimen;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_contador) not between 3 and 120 then
    raise exception 'Escribe el nombre del contador que confirmó la obligación' using errcode = '22023';
  end if;
  select * into v_fila from public.obligaciones_regimen where id = p_id for update;
  if not found or v_fila.retirado is not null then
    raise exception 'La obligación no existe o ya fue retirada' using errcode = '22023';
  end if;
  if v_fila.confirmado is not null then return; end if;
  update public.obligaciones_regimen
  set confirmado = now(), confirmado_por = auth.uid(), confirmado_contador = v_contador
  where id = p_id;
end $$;

create function public.retirar_obligacion_regimen(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fila public.obligaciones_regimen;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo para retirarla (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_fila from public.obligaciones_regimen where id = p_id for update;
  if not found then
    raise exception 'Obligación no encontrada' using errcode = '22023';
  end if;
  if v_fila.retirado is not null then return; end if;
  update public.obligaciones_regimen
  set retirado = now(), retirado_por = auth.uid(), motivo_retiro = v_motivo
  where id = p_id;
end $$;

create function public.obligaciones_empresa_erp(p_anio integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_actual integer := extract(year from now() at time zone 'America/Lima')::integer;
  v_regimen text;
  v_uit numeric;
  v_ingresos numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_anio is null or p_anio not between 2000 and v_actual then
    raise exception 'Año inválido' using errcode = '22023';
  end if;
  v_regimen := case when p_anio = v_actual then privado.regimen_vigente()
    else privado.regimen_en(make_date(p_anio, 12, 1)) end;
  v_uit := privado.parametro_tributario(p_anio, null, 'uit');
  select coalesce(sum(v.subtotal), 0) into v_ingresos
  from public.ventas_taller v
  where v.anulada is null
    and v.registrada >= make_timestamp(p_anio, 1, 1, 0, 0, 0) at time zone 'America/Lima'
    and v.registrada < make_timestamp(p_anio + 1, 1, 1, 0, 0, 0) at time zone 'America/Lima';

  return jsonb_build_object(
    'anio', p_anio,
    'regimen', v_regimen,
    'ingresos', v_ingresos,
    'uit', v_uit,
    'falta_uit', exists (
      select 1 from public.obligaciones_regimen o
      where o.regimen = v_regimen and o.retirado is null and o.confirmado is not null and o.unidad = 'uit'
    ) and v_uit is null,
    'pendientes_confirmar', (
      select count(*) from public.obligaciones_regimen o
      where o.regimen = v_regimen and o.retirado is null and o.confirmado is null
    ),
    'obligaciones', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', o.id, 'obligacion', o.obligacion, 'enlace', o.enlace_reporte,
          'desde', o.desde_ingresos * case when o.unidad = 'uit' then v_uit else 1 end,
          'hasta', o.hasta_ingresos * case when o.unidad = 'uit' then v_uit else 1 end,
          'fuente', o.fuente, 'contador', o.confirmado_contador
        ) order by o.obligacion)
      from public.obligaciones_regimen o
      where o.regimen = v_regimen and o.retirado is null and o.confirmado is not null
        and (o.unidad = 'soles' or v_uit is not null)
        and v_ingresos >= o.desde_ingresos * case when o.unidad = 'uit' then v_uit else 1 end
        and (o.hasta_ingresos is null
          or v_ingresos < o.hasta_ingresos * case when o.unidad = 'uit' then v_uit else 1 end)
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.guardar_obligacion_regimen(uuid, text, numeric, numeric, text, text, text, text),
  public.confirmar_obligacion_regimen(uuid, text), public.retirar_obligacion_regimen(uuid, text),
  public.obligaciones_empresa_erp(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_obligacion_regimen(uuid, text, numeric, numeric, text, text, text, text),
  public.confirmar_obligacion_regimen(uuid, text), public.retirar_obligacion_regimen(uuid, text),
  public.obligaciones_empresa_erp(integer)
  to authenticated;

-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (8 archivos)
-- 20261207040100_regimen_historial.sql … 20261207040800_cxp_manual_historial_costos.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.aprobar_cotizacion(uuid,text,text)') is not null and exists (select 1 from information_schema.columns where table_schema='public' and table_name='visitas' and column_name='cotizacion_aprobada_id')) then
    raise exception 'Falta una migración anterior (20261206000400_cotizacion_visita). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.cambiar_regimen_tributario(text,date,text,boolean)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261207040100_regimen_historial.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207040200_comprobantes_regimen.sql
-- ---------------------------------------------------------------------

-- PT-32.2 · Comprobantes permitidos según el régimen vigente.
--   · Con Nuevo RUS no se emiten facturas ni notas de crédito de facturas: solo boletas (y tickets).
--   · En RER, RMT y Régimen General se emiten boletas, facturas y sus notas de crédito.
--   · Sin régimen registrado se mantiene lo que ya se emitía, con un aviso para registrarlo.
-- La regla se aplica con disparadores antes de insertar, así no se reemplaza ninguna función de
-- emisión existente (preparar_cpe_venta, preparar_nota_credito, registrar_documento_servicio).
-- El régimen que cuenta es el vigente el día de la emisión (privado.regimen_vigente()).

create function privado.comprobantes_permitidos(p_regimen text) returns text[]
language sql immutable security definer set search_path = '' as $$
  select case when p_regimen = 'NRUS' then array['boleta'] else array['boleta', 'factura'] end;
$$;

create function privado.validar_comprobante_regimen() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_regimen text := privado.regimen_vigente();
  v_tipo text;
begin
  if v_regimen is distinct from 'NRUS' then
    return new;
  end if;
  v_tipo := case tg_table_name
    when 'notas_credito_erp' then to_jsonb(new)->>'tipo_afectado'
    else to_jsonb(new)->>'tipo'
  end;
  if v_tipo = 'factura' then
    if tg_table_name = 'notas_credito_erp' then
      raise exception 'Con Nuevo RUS no se emiten notas de crédito de facturas. Consulta al contador cómo corregir esa factura'
        using errcode = '22023';
    end if;
    raise exception 'Con Nuevo RUS no se emiten facturas: emite una boleta' using errcode = '22023';
  end if;
  return new;
end $$;

revoke all on function privado.comprobantes_permitidos(text), privado.validar_comprobante_regimen()
  from public, anon, authenticated, service_role;

create trigger validar_comprobante_regimen before insert on public.cpe_ventas_erp
  for each row execute function privado.validar_comprobante_regimen();
create trigger validar_comprobante_regimen before insert on public.notas_credito_erp
  for each row execute function privado.validar_comprobante_regimen();
create trigger validar_comprobante_regimen before insert on public.documentos_servicio
  for each row execute function privado.validar_comprobante_regimen();

-- Lo que la interfaz puede ofrecer hoy, con la explicación para el usuario.
create function public.comprobantes_permitidos_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_regimen text;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_regimen := privado.regimen_vigente();
  return jsonb_build_object(
    'regimen', v_regimen,
    'permitidos', to_jsonb(privado.comprobantes_permitidos(v_regimen)),
    'explicacion', case
      when v_regimen is null then
        'La empresa no tiene régimen registrado. Regístralo en Régimen tributario para que el sistema controle qué comprobantes se pueden emitir.'
      when v_regimen = 'NRUS' then
        'Con Nuevo RUS solo se emiten boletas y tickets: no se emiten facturas ni notas de crédito de facturas.'
      else
        'El régimen permite emitir boletas, facturas y sus notas de crédito.'
    end
  );
end $$;

revoke all on function public.comprobantes_permitidos_erp() from public, anon, authenticated, service_role;
grant execute on function public.comprobantes_permitidos_erp() to authenticated;

-- ---------------------------------------------------------------------
-- 20261207040300_topes_regimen.sql
-- ---------------------------------------------------------------------

-- PT-32.3 · Alertas de topes del régimen.
-- topes_regimen_erp(vista) compara lo acumulado del mes y del año en curso (hora de Lima) con los
-- topes confirmados por el contador en parametros_tributarios para el régimen vigente:
--   · ingresos: base sin IGV de las ventas vigentes (vista demo: todas; vista ruc: solo las que
--     tienen comprobante aceptado en producción y sin nota de crédito aceptada, igual que el
--     dashboard);
--   · compras: total de las órdenes recibidas y no anuladas.
-- El nivel es «aviso» desde el 80 % del tope y «alerta» desde el 100 %. Ningún tope se escribe aquí:
-- sin parámetros confirmados la función lo informa y no marca nada.

create function public.topes_regimen_erp(p_vista text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_ahora timestamp := now() at time zone 'America/Lima';
  v_anio integer := extract(year from v_ahora)::integer;
  v_desde_anio timestamptz := date_trunc('year', v_ahora) at time zone 'America/Lima';
  v_desde_mes timestamptz := date_trunc('month', v_ahora) at time zone 'America/Lima';
  v_regimen text;
  v_ruc boolean := p_vista = 'ruc';
  v_acumulados jsonb;
  v_topes jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_vista, '') not in ('demo', 'ruc') then
    raise exception 'Vista inválida' using errcode = '22023';
  end if;
  v_regimen := privado.regimen_vigente();

  with ventas as (
    select v.subtotal, v.registrada
    from public.ventas_taller v
    where v.anulada is null and v.registrada >= v_desde_anio
      and (not v_ruc or (
        exists (select 1 from public.cpe_ventas_erp c
          where c.venta_id = v.id and c.ambiente = 'produccion' and c.estado = 'aceptado')
        and not exists (select 1 from public.notas_credito_erp n
          where n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado')))
  ),
  compras as (
    select c.total, c.recibida_en from public.compras_erp c
    where c.recibida_en >= v_desde_anio and c.anulada is null
  )
  select jsonb_build_object(
    'ingresos_mes', coalesce((select sum(subtotal) from ventas where registrada >= v_desde_mes), 0),
    'ingresos_anio', coalesce((select sum(subtotal) from ventas), 0),
    'compras_mes', coalesce((select sum(total) from compras where recibida_en >= v_desde_mes), 0),
    'compras_anio', coalesce((select sum(total) from compras), 0)
  ) into v_acumulados;

  select coalesce(jsonb_agg(jsonb_build_object(
      'clave', t.clave,
      'tope', t.tope,
      'acumulado', t.acumulado,
      'porcentaje', round(t.acumulado * 100 / t.tope, 1),
      'falta', greatest(t.tope - t.acumulado, 0),
      'nivel', case when t.acumulado >= t.tope then 'alerta'
        when t.acumulado >= t.tope * 0.8 then 'aviso' else 'normal' end
    ) order by t.orden), '[]'::jsonb)
  into v_topes
  from (
    select k.clave, k.orden, privado.parametro_tributario(v_anio, v_regimen, k.clave) as tope,
      (v_acumulados->>k.acumulado)::numeric as acumulado
    from (values
      ('tope_ingresos_mes', 1, 'ingresos_mes'),
      ('tope_ingresos_anio', 2, 'ingresos_anio'),
      ('tope_compras_mes', 3, 'compras_mes'),
      ('tope_compras_anio', 4, 'compras_anio')
    ) as k(clave, orden, acumulado)
  ) t
  where v_regimen is not null and t.tope > 0;

  return v_acumulados || jsonb_build_object(
    'vista', p_vista,
    'anio', v_anio,
    'mes', to_char(v_ahora, 'YYYY-MM'),
    'regimen', v_regimen,
    'topes', v_topes,
    'pendientes_confirmar', (
      select count(*) from public.parametros_tributarios p
      where p.anio = v_anio and p.reemplazado is null and p.confirmado is null
        and (p.regimen is null or p.regimen = v_regimen)
    )
  );
end $$;

revoke all on function public.topes_regimen_erp(text) from public, anon, authenticated, service_role;
grant execute on function public.topes_regimen_erp(text) to authenticated;

-- ---------------------------------------------------------------------
-- 20261207040400_registros_ventas_compras.sql
-- ---------------------------------------------------------------------

-- PT-32.4 · Registro de Ventas y Registro de Compras por periodo (AAAA-MM).
--   · registro_ventas_erp: boletas y facturas emitidas en el ambiente de producción con fecha de
--     emisión en el periodo, y las notas de crédito del periodo como filas negativas que indican
--     el comprobante que modifican. Cada comprobante indica la nota de crédito que lo modifica.
--     Los totales suman solo lo aceptado por SUNAT; lo demás se lista con su estado.
--   · registro_compras_erp: órdenes recibidas en el periodo y no anuladas, con el proveedor, su RUC
--     y la referencia del comprobante del proveedor. El ERP no guarda el IGV de cada compra: la base
--     y el IGV se calculan con la tasa que ya usa el ERP sobre el total facturado y se marcan como
--     estimados hasta que el contador defina el registro de compras.
--   · Ambos informan el régimen que regía en el periodo (no el actual) y si aplica: con Nuevo RUS
--     estos registros no se llevan.
-- Pendiente: cuadrar con los comprobantes aceptados por el proveedor homologado (PT-14.1) y el
-- formato que indique el contador (PLE o SIRE).

create function privado.periodo_inicio(p_periodo text) returns date
language plpgsql immutable security definer set search_path = '' as $$
begin
  if coalesce(p_periodo, '') !~ '^(20[0-9]{2}|2100)-(0[1-9]|1[0-2])$' then
    raise exception 'Periodo inválido: usa el formato AAAA-MM' using errcode = '22023';
  end if;
  return to_date(p_periodo || '-01', 'YYYY-MM-DD');
end $$;
revoke all on function privado.periodo_inicio(text) from public, anon, authenticated, service_role;

create function public.registro_ventas_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inicio date;
  v_fin date;
  v_regimen text;
  v_filas jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_inicio := privado.periodo_inicio(p_periodo);
  v_fin := (v_inicio + interval '1 month')::date;
  v_regimen := privado.regimen_en(v_inicio);

  with filas as (
    select c.fecha_emision as fecha,
      case c.tipo when 'factura' then '01' else '03' end as tipo,
      c.serie, c.numero,
      case c.tipo when 'factura' then '6' else '1' end as tipo_documento,
      c.documento, c.receptor,
      v.subtotal as base, v.igv, v.total, c.estado,
      null::text as modifica,
      (select n.serie || '-' || n.numero from public.notas_credito_erp n
        where n.venta_id = c.venta_id and n.ambiente = 'produccion') as nota_credito,
      v.numero as venta, 1 as orden
    from public.cpe_ventas_erp c
    join public.ventas_taller v on v.id = c.venta_id
    where c.ambiente = 'produccion' and c.fecha_emision >= v_inicio and c.fecha_emision < v_fin
    union all
    select n.fecha_emision,
      '07', n.serie, n.numero,
      case c.tipo when 'factura' then '6' else '1' end,
      c.documento, c.receptor,
      -v.subtotal, -v.igv, -v.total, n.estado,
      case c.tipo when 'factura' then '01' else '03' end || ' ' || c.serie || '-' || c.numero,
      null,
      v.numero, 2
    from public.notas_credito_erp n
    join public.cpe_ventas_erp c on c.id = n.cpe_id
    join public.ventas_taller v on v.id = n.venta_id
    where n.ambiente = 'produccion' and n.fecha_emision >= v_inicio and n.fecha_emision < v_fin
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'fecha', fecha, 'tipo', tipo, 'serie', serie, 'numero', numero,
      'tipo_documento', tipo_documento, 'documento', documento, 'receptor', receptor,
      'base', base, 'igv', igv, 'total', total, 'estado', estado,
      'modifica', modifica, 'nota_credito', nota_credito, 'venta', venta
    ) order by fecha, orden, serie, numero), '[]'::jsonb)
  into v_filas from filas;

  return jsonb_build_object(
    'periodo', p_periodo,
    'regimen', v_regimen,
    'aplica', v_regimen is distinct from 'NRUS',
    'filas', v_filas,
    'cantidad', jsonb_array_length(v_filas),
    'base', coalesce((select sum((f->>'base')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'igv', coalesce((select sum((f->>'igv')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'total', coalesce((select sum((f->>'total')::numeric) from jsonb_array_elements(v_filas) f where f->>'estado' = 'aceptado'), 0),
    'no_aceptados', (select count(*) from jsonb_array_elements(v_filas) f where f->>'estado' <> 'aceptado')
  );
end $$;

create function public.registro_compras_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_inicio date;
  v_regimen text;
  v_desde timestamptz;
  v_hasta timestamptz;
  v_filas jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_inicio := privado.periodo_inicio(p_periodo);
  v_desde := v_inicio::timestamp at time zone 'America/Lima';
  v_hasta := (v_inicio + interval '1 month')::timestamp at time zone 'America/Lima';
  v_regimen := privado.regimen_en(v_inicio);

  select coalesce(jsonb_agg(jsonb_build_object(
      'fecha', (c.recibida_en at time zone 'America/Lima')::date,
      'orden', c.numero,
      'referencia', c.referencia_proveedor,
      'vence', c.vence,
      'tipo_documento', case when p.ruc is not null then '6' end,
      'documento', p.ruc,
      'proveedor', c.proveedor_nombre,
      'base', round(c.total / 1.18, 2),
      'igv', c.total - round(c.total / 1.18, 2),
      'total', c.total
    ) order by c.recibida_en, c.numero), '[]'::jsonb)
  into v_filas
  from public.compras_erp c
  join public.proveedores_erp p on p.id = c.proveedor_id
  where c.recibida_en >= v_desde and c.recibida_en < v_hasta and c.anulada is null;

  return jsonb_build_object(
    'periodo', p_periodo,
    'regimen', v_regimen,
    'aplica', v_regimen is distinct from 'NRUS',
    'igv_estimado', true,
    'filas', v_filas,
    'cantidad', jsonb_array_length(v_filas),
    'base', coalesce((select sum((f->>'base')::numeric) from jsonb_array_elements(v_filas) f), 0),
    'igv', coalesce((select sum((f->>'igv')::numeric) from jsonb_array_elements(v_filas) f), 0),
    'total', coalesce((select sum((f->>'total')::numeric) from jsonb_array_elements(v_filas) f), 0),
    'sin_referencia', (select count(*) from jsonb_array_elements(v_filas) f where f->>'referencia' is null)
  );
end $$;

revoke all on function public.registro_ventas_erp(text), public.registro_compras_erp(text)
  from public, anon, authenticated, service_role;
grant execute on function public.registro_ventas_erp(text), public.registro_compras_erp(text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207040500_obligaciones_regimen.sql
-- ---------------------------------------------------------------------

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

-- ---------------------------------------------------------------------
-- 20261207040600_ventas_suspendidas.sql
-- ---------------------------------------------------------------------

-- PT-09.1 · Ventas de mostrador suspendidas, guardadas en la base.
--   · Suspender guarda el cliente y las líneas (producto, almacén, cantidad y el precio de ese
--     momento) sin crear venta, sin mover stock y sin tocar la caja.
--   · Solo quien la creó o un admin la ve, la retoma o la anula (con motivo; nada se borra).
--   · Volver a suspender una venta retomada crea una versión nueva de sus líneas; las anteriores
--     quedan de consulta.
--   · Al confirmar, la venta se registra con crear_venta_mostrador usando el mismo identificador
--     de la suspendida: esa función ya revalida cliente, precio y existencia y es idempotente, así
--     que la suspendida queda vinculada a una única venta. Un disparador después de insertar la
--     venta la marca como convertida; no se reemplaza ninguna función de venta existente.

create table public.ventas_suspendidas (
  id uuid primary key,
  cliente_id uuid references public.clientes(id),
  estado text not null default 'suspendida' check (estado in ('suspendida', 'retomada', 'convertida', 'anulada')),
  version integer not null default 1 check (version between 1 and 1000),
  creada_por uuid not null references public.perfiles(id),
  creada timestamptz not null default now(),
  actualizada timestamptz not null default now(),
  retomada timestamptz,
  retomada_por uuid references public.perfiles(id),
  venta_id uuid unique references public.ventas_taller(id),
  convertida timestamptz,
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text,
  constraint ventas_suspendidas_conversion check (
    (estado = 'convertida') = (venta_id is not null and convertida is not null)
  ),
  constraint ventas_suspendidas_anulacion check (
    (estado = 'anulada') = (anulada is not null)
    and (anulada is null or (anulada_por is not null and length(btrim(motivo_anulacion)) between 3 and 240))
  )
);

create table public.ventas_suspendidas_lineas (
  id uuid primary key default gen_random_uuid(),
  suspendida_id uuid not null references public.ventas_suspendidas(id),
  version integer not null,
  orden integer not null check (orden between 1 and 20),
  producto_id text not null references public.productos(legacy_id),
  nombre text not null,
  unidad text not null,
  almacen text not null check (length(almacen) between 1 and 150),
  cantidad numeric(8,3) not null check (cantidad > 0 and cantidad < 1000),
  precio_con_igv numeric(12,2) not null check (precio_con_igv > 0),
  importe numeric(12,2) generated always as (round(cantidad * precio_con_igv, 2)) stored,
  unique (suspendida_id, version, orden),
  unique (suspendida_id, version, producto_id, almacen)
);

create index ventas_suspendidas_abiertas on public.ventas_suspendidas (creada_por, actualizada desc)
  where estado in ('suspendida', 'retomada');

alter table public.ventas_suspendidas enable row level security;
alter table public.ventas_suspendidas_lineas enable row level security;
revoke all on public.ventas_suspendidas, public.ventas_suspendidas_lineas from public, anon, authenticated, service_role;
grant select on public.ventas_suspendidas, public.ventas_suspendidas_lineas to authenticated;
create policy lectura_propietario on public.ventas_suspendidas for select to authenticated
  using ((select privado.rol_sistema()) = 'admin'
    or ((select privado.rol_sistema()) = 'vendedor' and creada_por = (select auth.uid())));
create policy lectura_propietario on public.ventas_suspendidas_lineas for select to authenticated
  using (exists (select 1 from public.ventas_suspendidas s where s.id = suspendida_id));
create trigger auditoria_ventas_suspendidas after insert or update or delete on public.ventas_suspendidas
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_ventas_suspendidas_lineas after insert or update or delete on public.ventas_suspendidas_lineas
  for each row execute function privado.registrar_auditoria();

-- Valida y guarda las líneas de una versión. Usa el precio vigente del catálogo como referencia.
create function privado.guardar_lineas_suspendida(p_id uuid, p_version integer, p_items jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb;
  v_posicion bigint;
  v_producto public.productos;
  v_cantidad numeric;
begin
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) not between 1 and 20 then
    raise exception 'Registra entre 1 y 20 líneas' using errcode = '22023';
  end if;
  for v_item, v_posicion in select value, ordinality from jsonb_array_elements(p_items) with ordinality loop
    if coalesce(length(v_item->>'producto'), 0) not between 1 and 150
      or coalesce(length(v_item->>'almacen'), 0) not between 1 and 150
      or coalesce(v_item->>'cantidad', '') !~ '^[0-9]{1,3}(\.[0-9]{1,3})?$' then
      raise exception 'Producto, almacén o cantidad inválidos' using errcode = '22023';
    end if;
    v_cantidad := (v_item->>'cantidad')::numeric;
    if v_cantidad <= 0 then
      raise exception 'La cantidad debe ser mayor que cero' using errcode = '22023';
    end if;
    select * into v_producto from public.productos
    where legacy_id = v_item->>'producto' and activo and tipo = 'almacenable'
      and round(precio_minorista, 2) between 0.01 and 999999.99;
    if not found or not exists (select 1 from privado.almacenes_stock_erp() a where a.id = v_item->>'almacen') then
      raise exception 'El producto o el almacén ya no está disponible para la venta' using errcode = '22023';
    end if;
    if exists (select 1 from public.ventas_suspendidas_lineas l where l.suspendida_id = p_id
      and l.version = p_version and l.producto_id = v_producto.legacy_id and l.almacen = v_item->>'almacen') then
      raise exception 'Cada producto y almacén va en una sola línea' using errcode = '22023';
    end if;
    insert into public.ventas_suspendidas_lineas
      (suspendida_id, version, orden, producto_id, nombre, unidad, almacen, cantidad, precio_con_igv)
    values (p_id, p_version, v_posicion::int, v_producto.legacy_id, left(btrim(v_producto.nombre), 1000),
      v_producto.unidad, v_item->>'almacen', v_cantidad, round(v_producto.precio_minorista, 2));
  end loop;
end $$;

create function public.suspender_venta_erp(p_id uuid, p_cliente uuid, p_items jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_fila public.ventas_suspendidas;
  v_version integer;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null then
    raise exception 'Venta suspendida inválida' using errcode = '22023';
  end if;
  if p_cliente is not null and not exists (select 1 from public.clientes where id = p_cliente and activo) then
    raise exception 'Cliente no disponible' using errcode = '22023';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('venta-suspendida:' || p_id::text, 0));
  if exists (select 1 from public.ventas_taller where id = p_id) then
    raise exception 'La venta ya está registrada: no se puede suspender' using errcode = '22023';
  end if;

  select * into v_fila from public.ventas_suspendidas where id = p_id for update;
  if not found then
    if (select count(*) from public.ventas_suspendidas
        where creada_por = auth.uid() and estado in ('suspendida', 'retomada')) >= 10 then
      raise exception 'Tienes diez ventas suspendidas: retoma o anula alguna antes de suspender otra' using errcode = '22023';
    end if;
    insert into public.ventas_suspendidas (id, cliente_id, creada_por)
    values (p_id, p_cliente, auth.uid());
    perform privado.guardar_lineas_suspendida(p_id, 1, p_items);
    return p_id;
  end if;

  if v_fila.creada_por <> auth.uid() and v_rol <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_fila.estado not in ('suspendida', 'retomada') then
    raise exception 'La venta suspendida ya se registró o se anuló' using errcode = '22023';
  end if;
  if v_fila.cliente_id is distinct from p_cliente then
    raise exception 'La venta suspendida es de otro cliente' using errcode = '22023';
  end if;
  -- Reintento con las mismas líneas: no crea otra versión.
  if v_fila.estado = 'suspendida' and (
    select jsonb_agg(jsonb_build_object('producto', l.producto_id, 'almacen', l.almacen, 'cantidad', l.cantidad) order by l.orden)
    from public.ventas_suspendidas_lineas l where l.suspendida_id = p_id and l.version = v_fila.version
  ) = (
    select jsonb_agg(jsonb_build_object('producto', x->>'producto', 'almacen', x->>'almacen',
      'cantidad', (x->>'cantidad')::numeric) order by o)
    from jsonb_array_elements(case when jsonb_typeof(p_items) = 'array' then p_items else '[]'::jsonb end)
      with ordinality as t(x, o)
    where coalesce(x->>'cantidad', '') ~ '^[0-9]{1,3}(\.[0-9]{1,3})?$'
  ) then
    return p_id;
  end if;
  v_version := v_fila.version + 1;
  update public.ventas_suspendidas
  set version = v_version, estado = 'suspendida', actualizada = now()
  where id = p_id;
  perform privado.guardar_lineas_suspendida(p_id, v_version, p_items);
  return p_id;
end $$;

-- Retomar: devuelve las líneas con el precio guardado, el precio y la existencia actuales.
-- No reserva stock: la venta se valida de nuevo al confirmarla.
create function public.retomar_venta_suspendida(p_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_fila public.ventas_suspendidas;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_fila from public.ventas_suspendidas where id = p_id for update;
  if not found or (v_fila.creada_por <> auth.uid() and v_rol <> 'admin') then
    raise exception 'Venta suspendida no encontrada' using errcode = '22023';
  end if;
  if v_fila.estado not in ('suspendida', 'retomada') then
    raise exception 'La venta suspendida ya se registró o se anuló' using errcode = '22023';
  end if;
  update public.ventas_suspendidas
  set estado = 'retomada', retomada = now(), retomada_por = auth.uid(), actualizada = now()
  where id = p_id;
  return jsonb_build_object(
    'id', v_fila.id,
    'cliente_id', v_fila.cliente_id,
    'lineas', coalesce((
      select jsonb_agg(jsonb_build_object(
          'producto_id', l.producto_id, 'nombre', coalesce(p.nombre, l.nombre),
          'unidad', coalesce(p.unidad, l.unidad), 'almacen', l.almacen, 'cantidad', l.cantidad,
          'precio_guardado', l.precio_con_igv,
          'precio', case when p.activo and p.tipo = 'almacenable' then round(p.precio_minorista, 2) end,
          'existencia', coalesce((
            select s.existencia from privado.buscar_stock_erp(l.producto_id, false) s
            where s.producto_id = l.producto_id and s.almacen = l.almacen
          ), 0)
        ) order by l.orden)
      from public.ventas_suspendidas_lineas l
      left join public.productos p on p.legacy_id = l.producto_id
      where l.suspendida_id = p_id and l.version = v_fila.version
    ), '[]'::jsonb)
  );
end $$;

create function public.anular_venta_suspendida(p_id uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_fila public.ventas_suspendidas;
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_fila from public.ventas_suspendidas where id = p_id for update;
  if not found or (v_fila.creada_por <> auth.uid() and v_rol <> 'admin') then
    raise exception 'Venta suspendida no encontrada' using errcode = '22023';
  end if;
  if v_fila.estado = 'anulada' then return; end if;
  if v_fila.estado = 'convertida' then
    raise exception 'La venta ya se registró: anúlala desde la venta' using errcode = '22023';
  end if;
  update public.ventas_suspendidas
  set estado = 'anulada', anulada = now(), anulada_por = auth.uid(), motivo_anulacion = v_motivo,
    actualizada = now()
  where id = p_id;
end $$;

create function public.listar_ventas_suspendidas_erp(p_cliente uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
begin
  if coalesce(v_rol, '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
        'id', s.id, 'estado', s.estado, 'actualizada', s.actualizada,
        'cliente_id', s.cliente_id, 'cliente', coalesce(c.nombre, 'Cliente de mostrador'),
        'creada_por', pf.nombre, 'propia', s.creada_por = auth.uid(),
        'lineas', (select count(*) from public.ventas_suspendidas_lineas l
          where l.suspendida_id = s.id and l.version = s.version),
        'total', (select coalesce(sum(l.importe), 0) from public.ventas_suspendidas_lineas l
          where l.suspendida_id = s.id and l.version = s.version)
      ) order by s.actualizada desc)
    from public.ventas_suspendidas s
    left join public.clientes c on c.id = s.cliente_id
    join public.perfiles pf on pf.id = s.creada_por
    where s.estado in ('suspendida', 'retomada')
      and (v_rol = 'admin' or s.creada_por = auth.uid())
      and (p_cliente is null or s.cliente_id = p_cliente)
  ), '[]'::jsonb);
end $$;

-- La venta registrada con el identificador de una suspendida la deja convertida.
create function privado.convertir_venta_suspendida() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_fila public.ventas_suspendidas;
begin
  select * into v_fila from public.ventas_suspendidas where id = new.id for update;
  if not found then return new; end if;
  if v_fila.estado not in ('suspendida', 'retomada') then
    raise exception 'La venta suspendida ya se registró o se anuló' using errcode = '22023';
  end if;
  if v_fila.creada_por <> new.registrada_por and coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Solo quien suspendió la venta o un admin puede registrarla' using errcode = '42501';
  end if;
  if v_fila.cliente_id is distinct from new.cliente_mostrador_id then
    raise exception 'La venta suspendida es de otro cliente' using errcode = '22023';
  end if;
  update public.ventas_suspendidas
  set estado = 'convertida', venta_id = new.id, convertida = now(), actualizada = now()
  where id = new.id;
  return new;
end $$;

create trigger convertir_venta_suspendida after insert on public.ventas_taller
  for each row execute function privado.convertir_venta_suspendida();

revoke all on function privado.guardar_lineas_suspendida(uuid, integer, jsonb),
  privado.convertir_venta_suspendida()
  from public, anon, authenticated, service_role;
revoke all on function public.suspender_venta_erp(uuid, uuid, jsonb), public.retomar_venta_suspendida(uuid),
  public.anular_venta_suspendida(uuid, text), public.listar_ventas_suspendidas_erp(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.suspender_venta_erp(uuid, uuid, jsonb), public.retomar_venta_suspendida(uuid),
  public.anular_venta_suspendida(uuid, text), public.listar_ventas_suspendidas_erp(uuid)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207040700_aprobacion_compras.sql
-- ---------------------------------------------------------------------

-- PT-08.1 · Orden de compra con aprobación sobre un tope configurable.
--   · Estados de aprobación: borrador → por_aprobar → aprobada; la recepción (recibida_en) y la
--     anulación siguen en sus columnas. Una orden solo se recibe aprobada.
--   · Enviar a aprobación aprueba sola la orden que no supera el tope vigente; la que lo supera
--     queda «por aprobar» hasta que un administrador la aprueba. Sin tope configurado, toda orden
--     pasa por aprobación.
--   · El tope se guarda en tope_aprobacion_compras con su historial (nada se borra).
--   · Una orden por aprobar o aprobada no cambia de líneas ni de total: se devuelve a borrador
--     con motivo para corregirla.
-- No se reemplaza crear, editar, recibir ni anular compra: las reglas viven en disparadores. Las
-- compras siguen siendo solo de administración hasta que PT-12/PT-31 habiliten otros roles.

alter table public.compras_erp
  add column aprobacion text not null default 'borrador'
    check (aprobacion in ('borrador', 'por_aprobar', 'aprobada')),
  add column enviada timestamptz,
  add column enviada_por uuid references public.perfiles(id),
  add column aprobada timestamptz,
  add column aprobada_por uuid references public.perfiles(id),
  add column aprobacion_automatica boolean,
  add column tope_aplicado numeric(12,2),
  add column motivo_devolucion text check (length(motivo_devolucion) <= 240);

-- Las órdenes ya recibidas quedan aprobadas (históricas, sin aprobador); las pendientes pasan por
-- aprobación desde el borrador.
update public.compras_erp set aprobacion = 'aprobada' where recibida_en is not null;

create table public.tope_aprobacion_compras (
  id uuid primary key default gen_random_uuid(),
  tope numeric(12,2) not null check (tope >= 0),
  motivo text not null check (length(btrim(motivo)) between 3 and 240),
  registrado_por uuid not null references public.perfiles(id),
  registrado timestamptz not null default now()
);
alter table public.tope_aprobacion_compras enable row level security;
revoke all on public.tope_aprobacion_compras from public, anon, authenticated, service_role;
grant select on public.tope_aprobacion_compras to authenticated;
create policy lectura_admin on public.tope_aprobacion_compras for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');
create trigger auditoria_tope_aprobacion_compras after insert or update or delete on public.tope_aprobacion_compras
  for each row execute function privado.registrar_auditoria();

create function privado.tope_aprobacion_compra() returns numeric
language sql stable security definer set search_path = '' as $$
  select t.tope from public.tope_aprobacion_compras t order by t.registrado desc, t.id desc limit 1;
$$;

-- Reglas de la orden según su estado de aprobación.
create function privado.controlar_aprobacion_compra() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.recibida_en is not null and old.recibida_en is null and new.aprobacion <> 'aprobada' then
    raise exception 'La orden debe estar aprobada antes de recibirla' using errcode = '22023';
  end if;
  if new.total is distinct from old.total and old.aprobacion <> 'borrador' then
    raise exception 'La orden está por aprobar o aprobada: devuélvela a borrador para corregirla' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger controlar_aprobacion_compra before update on public.compras_erp
  for each row execute function privado.controlar_aprobacion_compra();

create function privado.controlar_lineas_compra() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.compras_erp c
    where c.id = coalesce(new.compra_id, old.compra_id) and c.aprobacion <> 'borrador') then
    raise exception 'La orden está por aprobar o aprobada: devuélvela a borrador para corregirla' using errcode = '22023';
  end if;
  return coalesce(new, old);
end $$;
create trigger controlar_lineas_compra before insert or update or delete on public.lineas_compra_erp
  for each row execute function privado.controlar_lineas_compra();

revoke all on function privado.tope_aprobacion_compra(), privado.controlar_aprobacion_compra(),
  privado.controlar_lineas_compra() from public, anon, authenticated, service_role;

create function public.guardar_tope_aprobacion_compra(p_tope numeric, p_motivo text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_id uuid;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_tope is null or p_tope < 0 or p_tope > 9999999999.99 or scale(p_tope) > 2 then
    raise exception 'El tope debe ser un monto en soles con hasta dos decimales' using errcode = '22023';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del cambio (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  if privado.tope_aprobacion_compra() is not distinct from p_tope then
    return (select id from public.tope_aprobacion_compras order by registrado desc, id desc limit 1);
  end if;
  insert into public.tope_aprobacion_compras (tope, motivo, registrado_por)
  values (p_tope, v_motivo, auth.uid()) returning id into v_id;
  return v_id;
end $$;

create function public.enviar_compra_aprobacion(p_compra uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_compra public.compras_erp;
  v_tope numeric := privado.tope_aprobacion_compra();
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.anulada is not null or v_compra.recibida_en is not null then
    raise exception 'La orden ya está anulada o recibida' using errcode = '22023';
  end if;
  if v_compra.aprobacion <> 'borrador' then
    return v_compra.aprobacion;
  end if;
  if v_compra.total <= 0 then
    raise exception 'La orden debe tener un importe positivo' using errcode = '22023';
  end if;
  if v_tope is not null and v_compra.total <= v_tope then
    update public.compras_erp set aprobacion = 'aprobada', enviada = now(), enviada_por = auth.uid(),
      aprobada = now(), aprobada_por = auth.uid(), aprobacion_automatica = true, tope_aplicado = v_tope,
      motivo_devolucion = null
    where id = p_compra;
    return 'aprobada';
  end if;
  update public.compras_erp set aprobacion = 'por_aprobar', enviada = now(), enviada_por = auth.uid(),
    aprobada = null, aprobada_por = null, aprobacion_automatica = null, tope_aplicado = v_tope,
    motivo_devolucion = null
  where id = p_compra;
  return 'por_aprobar';
end $$;

create function public.aprobar_compra_erp(p_compra uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := privado.rol_sistema();
  v_compra public.compras_erp;
begin
  if v_rol is null then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_rol <> 'admin' then
    if v_compra.tope_aplicado is null or v_compra.total > v_compra.tope_aplicado then
      raise exception 'Solo un administrador aprueba órdenes sobre el tope de aprobación' using errcode = '42501';
    end if;
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if v_compra.aprobacion = 'aprobada' then return; end if;
  if v_compra.aprobacion <> 'por_aprobar' or v_compra.anulada is not null then
    raise exception 'Solo se aprueba una orden enviada a aprobación' using errcode = '22023';
  end if;
  update public.compras_erp set aprobacion = 'aprobada', aprobada = now(), aprobada_por = auth.uid(),
    aprobacion_automatica = false
  where id = p_compra;
end $$;

create function public.devolver_compra_borrador(p_compra uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_compra public.compras_erp;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo (de 3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_compra from public.compras_erp where id = p_compra for update;
  if not found then
    raise exception 'Orden no encontrada' using errcode = '22023';
  end if;
  if v_compra.recibida_en is not null or v_compra.anulada is not null then
    raise exception 'La orden ya está recibida o anulada' using errcode = '22023';
  end if;
  if v_compra.aprobacion = 'borrador' then return; end if;
  update public.compras_erp set aprobacion = 'borrador', aprobada = null, aprobada_por = null,
    aprobacion_automatica = null, motivo_devolucion = v_motivo
  where id = p_compra;
end $$;

revoke all on function public.guardar_tope_aprobacion_compra(numeric, text), public.enviar_compra_aprobacion(uuid),
  public.aprobar_compra_erp(uuid), public.devolver_compra_borrador(uuid, text)
  from public, anon, authenticated, service_role;
grant execute on function public.guardar_tope_aprobacion_compra(numeric, text), public.enviar_compra_aprobacion(uuid),
  public.aprobar_compra_erp(uuid), public.devolver_compra_borrador(uuid, text)
  to authenticated;

-- ---------------------------------------------------------------------
-- 20261207040800_cxp_manual_historial_costos.sql
-- ---------------------------------------------------------------------

-- PT-08.4: cuentas por pagar sin compra (servicios, alquiler) con vencimiento, y consulta del
-- último costo por proveedor y producto.
--   · La CxP manual se registra con acreedor, concepto, emisión, vencimiento y total (solo admin).
--   · Se paga como las compras (admin o caja); el efectivo con turno abierto sale de la caja.
--   · Nada se borra: una CxP sin pagos se anula con motivo.
--   · El historial de costos sale de las compras recibidas y no anuladas.

create table public.cxp_manual_erp (
  id uuid primary key,
  numero bigint generated always as identity unique,
  proveedor_id uuid references public.proveedores_erp(id),
  acreedor text not null check (length(acreedor) between 2 and 120),
  concepto text not null check (length(concepto) between 3 and 240),
  documento text check (length(documento) <= 100),
  emitida date not null check (isfinite(emitida)),
  vence date not null check (isfinite(vence) and vence >= emitida),
  total numeric(12,2) not null check (total > 0),
  registrada_por uuid not null references public.perfiles(id),
  registrada timestamptz not null default now(),
  anulada timestamptz,
  anulada_por uuid references public.perfiles(id),
  motivo_anulacion text check (length(motivo_anulacion) between 3 and 240)
);

create table public.pagos_cxp_manual_erp (
  id uuid primary key,
  cxp_id uuid not null references public.cxp_manual_erp(id),
  importe numeric(12,2) not null check (importe > 0),
  medio text not null check (medio in ('efectivo','transferencia','tarjeta','billetera')),
  referencia text check (length(referencia) <= 100),
  registrado_por uuid not null references public.perfiles(id),
  registrado_en timestamptz not null default now(),
  movimiento_caja_id uuid unique references public.caja_movimientos(id)
);

create index cxp_manual_erp_vence_idx on public.cxp_manual_erp(vence, numero);
create index pagos_cxp_manual_erp_cxp_idx on public.pagos_cxp_manual_erp(cxp_id, registrado_en desc);

alter table public.cxp_manual_erp enable row level security;
alter table public.pagos_cxp_manual_erp enable row level security;
revoke all on public.cxp_manual_erp, public.pagos_cxp_manual_erp from public, anon, authenticated, service_role;
grant select on public.cxp_manual_erp, public.pagos_cxp_manual_erp to authenticated;
create policy cxp_manual_lectura on public.cxp_manual_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create policy pagos_cxp_manual_lectura on public.pagos_cxp_manual_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_cxp_manual_erp after insert or update or delete on public.cxp_manual_erp
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_pagos_cxp_manual_erp after insert or update or delete on public.pagos_cxp_manual_erp
  for each row execute function privado.registrar_auditoria();

create view public.resumen_cxp_manual_erp with (security_invoker = true) as
select c.id, c.numero, c.proveedor_id, c.acreedor, c.concepto, c.documento, c.emitida, c.vence, c.total,
  c.registrada, c.anulada, c.motivo_anulacion,
  coalesce(p.pagado, 0)::numeric(12,2) as pagado,
  case when c.anulada is null then (c.total - coalesce(p.pagado, 0))::numeric(12,2) else 0::numeric(12,2) end as saldo
from public.cxp_manual_erp c
left join lateral (
  select sum(importe) as pagado from public.pagos_cxp_manual_erp where cxp_id = c.id
) p on true;
revoke all on public.resumen_cxp_manual_erp from public, anon, authenticated, service_role;
grant select on public.resumen_cxp_manual_erp to authenticated;

-- El efectivo pagado con un turno abierto sale de la caja del operador, como en las compras.
create function privado.aplicar_pago_cxp_manual_caja() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_turno uuid;
  v_numero bigint;
begin
  if new.medio <> 'efectivo' then return new; end if;
  perform privado.bloquear_caja(new.registrado_por);
  select id into v_turno from public.caja_turnos
  where operador_id = new.registrado_por and cerrada is null;
  if not found then return new; end if;
  select numero into strict v_numero from public.cxp_manual_erp where id = new.cxp_id;
  new.movimiento_caja_id := public.registrar_movimiento_caja(
    gen_random_uuid(), v_turno, 'retiro', new.importe, 'Pago de cuenta por pagar CP-' || v_numero
  );
  return new;
end $$;
revoke all on function privado.aplicar_pago_cxp_manual_caja() from public, anon, authenticated, service_role;
create trigger aplicar_pago_cxp_manual_caja before insert on public.pagos_cxp_manual_erp
  for each row execute function privado.aplicar_pago_cxp_manual_caja();

create function public.registrar_cxp_manual(
  p_id uuid, p_proveedor uuid, p_acreedor text, p_concepto text, p_documento text,
  p_emitida date, p_vence date, p_total numeric
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_acreedor text := nullif(btrim(coalesce(p_acreedor, '')), '');
  v_concepto text := btrim(coalesce(p_concepto, ''));
  v_documento text := nullif(btrim(coalesce(p_documento, '')), '');
  v_cxp public.cxp_manual_erp;
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_proveedor is not null then
    select nombre into v_acreedor from public.proveedores_erp where id = p_proveedor;
    if not found then
      raise exception 'Proveedor no encontrado' using errcode = '22023';
    end if;
  end if;
  if p_id is null then
    raise exception 'Solicitud inválida' using errcode = '22023';
  end if;
  if coalesce(length(v_acreedor), 0) not between 2 and 120 then
    raise exception 'Escribe el acreedor (2 a 120 caracteres) o elige un proveedor' using errcode = '22023';
  end if;
  if length(v_concepto) not between 3 and 240 then
    raise exception 'Escribe el concepto (3 a 240 caracteres)' using errcode = '22023';
  end if;
  if length(v_documento) > 100 then
    raise exception 'El documento admite hasta 100 caracteres' using errcode = '22023';
  end if;
  if p_emitida is null or p_vence is null or not isfinite(p_emitida) or not isfinite(p_vence) then
    raise exception 'Indica la fecha de emisión y la de vencimiento' using errcode = '22023';
  end if;
  if p_emitida > (now() at time zone 'America/Lima')::date then
    raise exception 'La fecha de emisión no puede ser futura' using errcode = '22023';
  end if;
  if p_vence < p_emitida then
    raise exception 'El vencimiento no puede ser anterior a la emisión' using errcode = '22023';
  end if;
  if p_total is null or p_total <= 0 or p_total > 9999999999.99 or scale(p_total) > 2 then
    raise exception 'El total debe ser mayor que cero, con hasta dos decimales' using errcode = '22023';
  end if;

  select * into v_cxp from public.cxp_manual_erp where id = p_id;
  if found then
    if v_cxp.registrada_por = auth.uid() and v_cxp.proveedor_id is not distinct from p_proveedor
      and v_cxp.acreedor = v_acreedor and v_cxp.concepto = v_concepto
      and v_cxp.documento is not distinct from v_documento and v_cxp.emitida = p_emitida
      and v_cxp.vence = p_vence and v_cxp.total = p_total then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otra cuenta por pagar' using errcode = '22023';
  end if;

  insert into public.cxp_manual_erp (id, proveedor_id, acreedor, concepto, documento, emitida, vence, total, registrada_por)
  values (p_id, p_proveedor, v_acreedor, v_concepto, v_documento, p_emitida, p_vence, p_total, auth.uid());
  return p_id;
end $$;

create function public.pagar_cxp_manual(
  p_id uuid, p_cxp uuid, p_importe numeric, p_medio text, p_referencia text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_cxp public.cxp_manual_erp;
  v_pago public.pagos_cxp_manual_erp;
  v_saldo numeric;
  v_referencia text := nullif(btrim(coalesce(p_referencia, '')), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_importe is null or p_importe <= 0 or p_importe > 9999999999.99 or scale(p_importe) > 2
    or coalesce(p_medio, '') not in ('efectivo','tarjeta','transferencia','billetera') or length(v_referencia) > 100 then
    raise exception 'Pago inválido: revisa el importe, el medio y la referencia' using errcode = '22023';
  end if;
  select * into v_cxp from public.cxp_manual_erp where id = p_cxp for update;
  if not found then
    raise exception 'Cuenta por pagar no encontrada' using errcode = '22023';
  end if;
  select * into v_pago from public.pagos_cxp_manual_erp where id = p_id;
  if found then
    if v_pago.cxp_id = p_cxp and v_pago.importe = p_importe and v_pago.medio = p_medio
      and v_pago.referencia is not distinct from v_referencia and v_pago.registrado_por = auth.uid() then
      return p_id;
    end if;
    raise exception 'La solicitud ya se usó para otro pago' using errcode = '22023';
  end if;
  if v_cxp.anulada is not null then
    raise exception 'La cuenta por pagar está anulada' using errcode = '22023';
  end if;
  select v_cxp.total - coalesce(sum(importe), 0) into v_saldo
    from public.pagos_cxp_manual_erp where cxp_id = p_cxp;
  if p_importe > v_saldo then
    raise exception 'El pago excede el saldo de la cuenta' using errcode = '22023';
  end if;
  insert into public.pagos_cxp_manual_erp (id, cxp_id, importe, medio, referencia, registrado_por)
  values (p_id, p_cxp, p_importe, p_medio, v_referencia, auth.uid());
  return p_id;
end $$;

create function public.anular_cxp_manual(p_cxp uuid, p_motivo text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_cxp public.cxp_manual_erp;
  v_motivo text := btrim(coalesce(p_motivo, ''));
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo de la anulación (3 a 240 caracteres)' using errcode = '22023';
  end if;
  select * into v_cxp from public.cxp_manual_erp where id = p_cxp for update;
  if not found then
    raise exception 'Cuenta por pagar no encontrada' using errcode = '22023';
  end if;
  if v_cxp.anulada is not null then return; end if;
  if exists (select 1 from public.pagos_cxp_manual_erp where cxp_id = p_cxp) then
    raise exception 'La cuenta ya tiene pagos: no se puede anular' using errcode = '22023';
  end if;
  update public.cxp_manual_erp set anulada = now(), anulada_por = auth.uid(), motivo_anulacion = v_motivo
  where id = p_cxp;
end $$;

-- Último costo por proveedor de cada producto pedido, según las compras recibidas y no anuladas.
create function public.historial_costos_erp(p_productos text[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') <> 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_productos is null or coalesce(array_length(p_productos, 1), 0) > 100 then
    raise exception 'Consulta hasta 100 productos a la vez' using errcode = '22023';
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'producto', x.producto, 'proveedor_id', x.proveedor_id, 'proveedor', x.proveedor_nombre,
      'costo', x.costo_unitario, 'fecha', x.recibida_en, 'compra', x.numero, 'compras', x.compras
    ) order by x.producto, x.recibida_en desc)
    from (
      select distinct on (l.producto, c.proveedor_id)
        l.producto, c.proveedor_id, c.proveedor_nombre, l.costo_unitario, c.recibida_en, c.numero,
        count(*) over (partition by l.producto, c.proveedor_id) as compras
      from public.lineas_compra_erp l
      join public.compras_erp c on c.id = l.compra_id
      where l.producto = any (p_productos) and c.recibida_en is not null and c.anulada is null
      order by l.producto, c.proveedor_id, c.recibida_en desc, c.numero desc
    ) x
  ), '[]'::jsonb);
end $$;

revoke all on function public.registrar_cxp_manual(uuid,uuid,text,text,text,date,date,numeric),
  public.pagar_cxp_manual(uuid,uuid,numeric,text,text), public.anular_cxp_manual(uuid,text),
  public.historial_costos_erp(text[])
  from public, anon, service_role;
grant execute on function public.registrar_cxp_manual(uuid,uuid,text,text,text,date,date,numeric),
  public.pagar_cxp_manual(uuid,uuid,numeric,text,text), public.anular_cxp_manual(uuid,text),
  public.historial_costos_erp(text[])
  to authenticated;

-- ---------------------------------------------------------------------
-- Registro en el historial de migraciones de Supabase (si existe)
-- ---------------------------------------------------------------------
do $$
begin
  if to_regclass('supabase_migrations.schema_migrations') is null then
    return;
  end if;
  create temp table _migraciones_sefting (v text, n text) on commit drop;
  insert into _migraciones_sefting values
      ('20261207040100','regimen_historial'),
      ('20261207040200','comprobantes_regimen'),
      ('20261207040300','topes_regimen'),
      ('20261207040400','registros_ventas_compras'),
      ('20261207040500','obligaciones_regimen'),
      ('20261207040600','ventas_suspendidas'),
      ('20261207040700','aprobacion_compras'),
      ('20261207040800','cxp_manual_historial_costos');
  if exists (select 1 from information_schema.columns
             where table_schema = 'supabase_migrations'
               and table_name = 'schema_migrations' and column_name = 'name') then
    execute 'insert into supabase_migrations.schema_migrations (version, name)
             select v, n from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  else
    execute 'insert into supabase_migrations.schema_migrations (version)
             select v from _migraciones_sefting m
             where not exists (select 1 from supabase_migrations.schema_migrations s where s.version = m.v)';
  end if;
end $$;

commit;

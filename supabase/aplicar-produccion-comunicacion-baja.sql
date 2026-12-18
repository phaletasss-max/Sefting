-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261218110000_comunicacion_baja.sql … 20261218110000_comunicacion_baja.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.cambiar_interruptor_erp(text,boolean,text)') is not null) then
    raise exception 'Falta una migración anterior (20261218100000_interruptores_operativos). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.bajas_cpe_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261218110000_comunicacion_baja.sql
-- ---------------------------------------------------------------------

-- PT-14.2: comunicación de baja. Anula ante SUNAT una boleta o factura aceptada, dentro del
-- plazo, sin emitir nota de crédito. El proveedor PSE/OSE devuelve un ticket que se consulta
-- hasta que SUNAT confirma. Al aceptarse, el comprobante pasa a «anulado» (deja de contar como
-- ingreso en los reportes, que solo cuentan los aceptados) y la venta ya se puede anular en el
-- ERP con su flujo normal, que regresa stock y dinero.
-- Reglas: comprobante aceptado; plazo de 7 días calendario desde su emisión; sin nota de
-- crédito; venta sin anular; una baja vigente por comprobante (si SUNAT la rechaza, se puede
-- preparar otra). Solo el servidor, con la clave de servicio, registra la respuesta.

alter table public.cpe_ventas_erp drop constraint cpe_ventas_erp_estado_check;
alter table public.cpe_ventas_erp add constraint cpe_ventas_erp_estado_check
  check (estado in ('preparado','enviando','pendiente','incierto','aceptado','rechazado','anulado'));

create table public.bajas_cpe_erp (
  id uuid primary key default gen_random_uuid(),
  cpe_id uuid not null references public.cpe_ventas_erp(id),
  venta_id uuid not null references public.ventas_taller(id),
  ambiente text not null check (ambiente in ('pruebas','produccion')),
  motivo text not null check (length(btrim(motivo)) between 3 and 100),
  estado text not null default 'preparado'
    check (estado in ('preparado','enviando','pendiente','incierto','aceptado','rechazado')),
  fecha_solicitud date not null,
  ticket text check (length(ticket) <= 60),
  codigo text check (length(codigo) <= 24),
  mensaje text check (length(mensaje) <= 500),
  xml text check (length(xml) <= 2048),
  cdr text check (length(cdr) <= 2048),
  proveedor text check (proveedor in ('simulado','pse')),
  creado_por uuid not null references public.perfiles(id),
  creada timestamptz not null default now(),
  actualizada timestamptz not null default now(),
  foreign key (cpe_id, venta_id) references public.cpe_ventas_erp(id, venta_id)
);
create unique index bajas_cpe_erp_vigente on public.bajas_cpe_erp(cpe_id) where estado <> 'rechazado';
alter table public.bajas_cpe_erp enable row level security;
revoke all on public.bajas_cpe_erp from public, anon, authenticated, service_role;
grant select on public.bajas_cpe_erp to authenticated;
create policy leer_bajas_cpe on public.bajas_cpe_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin','caja'));
create trigger auditoria_bajas_cpe after insert or update on public.bajas_cpe_erp
  for each row execute function privado.registrar_auditoria();

create function public.preparar_baja_cpe(p_venta uuid, p_ambiente text, p_motivo text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_existente public.bajas_cpe_erp;
  v_motivo text := regexp_replace(btrim(coalesce(p_motivo, '')), '\s+', ' ', 'g');
  v_hoy date := (now() at time zone 'America/Lima')::date;
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 100 then
    raise exception 'Escribe el motivo de la baja (3 a 100 caracteres)' using errcode = '22023';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found then raise exception 'Venta no encontrada' using errcode = '22023'; end if;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta for update;
  if not found or v_cpe.estado <> 'aceptado' then
    raise exception 'La baja requiere un comprobante aceptado por SUNAT' using errcode = '22023';
  end if;
  if v_cpe.ambiente is distinct from p_ambiente then
    raise exception 'El comprobante se emitió en otro ambiente' using errcode = '22023';
  end if;
  select * into v_existente from public.bajas_cpe_erp where cpe_id = v_cpe.id and estado <> 'rechazado';
  if found then
    if v_existente.motivo = v_motivo then return v_existente.id; end if;
    raise exception 'El comprobante ya tiene una comunicación de baja en curso' using errcode = '22023';
  end if;
  if v_venta.anulada is not null then
    raise exception 'La venta ya está anulada' using errcode = '22023';
  end if;
  if exists (select 1 from public.notas_credito_erp n where n.venta_id = p_venta and n.estado <> 'rechazado') then
    raise exception 'El comprobante tiene una nota de crédito: no se puede dar de baja' using errcode = '22023';
  end if;
  if v_hoy - v_cpe.fecha_emision > 7 then
    raise exception 'Venció el plazo de 7 días para comunicar la baja: emite una nota de crédito' using errcode = '22023';
  end if;
  insert into public.bajas_cpe_erp (cpe_id, venta_id, ambiente, motivo, fecha_solicitud, creado_por)
  values (v_cpe.id, p_venta, v_cpe.ambiente, v_motivo, v_hoy, auth.uid())
  returning id into v_id;
  return v_id;
end $$;

create function public.iniciar_envio_baja_cpe(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  update public.bajas_cpe_erp set estado = 'enviando', actualizada = now()
  where id = p_id and estado = 'preparado'
    and fecha_solicitud = (now() at time zone 'America/Lima')::date;
  return found;
end $$;

-- Solo el servidor, con la clave de servicio, registra lo que responde el proveedor.
create function public.registrar_respuesta_baja_cpe(
  p_id uuid, p_estado text, p_codigo text, p_mensaje text, p_ticket text,
  p_xml text, p_cdr text, p_proveedor text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_baja public.bajas_cpe_erp;
begin
  if coalesce(p_estado, '') not in ('pendiente', 'incierto', 'aceptado', 'rechazado')
     or (p_estado = 'aceptado' and p_codigo is distinct from '0')
     or coalesce(p_proveedor, '') not in ('simulado', 'pse') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  select * into v_baja from public.bajas_cpe_erp where id = p_id for update;
  if not found or v_baja.estado not in ('enviando', 'pendiente', 'incierto') then
    return false;
  end if;
  if p_proveedor = 'simulado' and v_baja.ambiente <> 'pruebas' then
    raise exception 'El modo simulado solo opera en el ambiente de pruebas' using errcode = '22023';
  end if;
  update public.bajas_cpe_erp set
    estado = p_estado,
    codigo = left(p_codigo, 24),
    mensaje = left(nullif(btrim(p_mensaje), ''), 500),
    ticket = coalesce(left(nullif(btrim(p_ticket), ''), 60), ticket),
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    proveedor = p_proveedor,
    actualizada = now()
  where id = p_id;
  if p_estado = 'aceptado' then
    update public.cpe_ventas_erp set estado = 'anulado', actualizada = now()
    where id = v_baja.cpe_id and estado = 'aceptado';
  end if;
  return true;
end $$;

create function public.bajas_cpe_por_consultar()
returns table (id uuid, venta_id uuid, estado text, actualizada timestamptz)
language sql stable security definer set search_path = '' as $$
  select b.id, b.venta_id, b.estado, b.actualizada
  from public.bajas_cpe_erp b
  where privado.rol_sistema() = 'admin' and b.estado in ('enviando', 'pendiente', 'incierto')
  order by b.actualizada;
$$;

revoke all on function public.preparar_baja_cpe(uuid, text, text),
  public.iniciar_envio_baja_cpe(uuid),
  public.registrar_respuesta_baja_cpe(uuid, text, text, text, text, text, text, text),
  public.bajas_cpe_por_consultar()
  from public, anon, authenticated, service_role;
grant execute on function public.preparar_baja_cpe(uuid, text, text),
  public.iniciar_envio_baja_cpe(uuid), public.bajas_cpe_por_consultar() to authenticated;
grant execute on function public.registrar_respuesta_baja_cpe(uuid, text, text, text, text, text, text, text)
  to service_role;

-- Una venta con comprobante solo se anula si SUNAT lo rechazó, si tiene una nota de crédito
-- aceptada o si su comprobante se dio de baja.
create or replace function privado.proteger_venta_con_cpe() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.anulada is not null and old.anulada is null
    and exists (select 1 from public.cpe_ventas_erp c where c.venta_id = old.id and c.estado not in ('rechazado', 'anulado'))
    and not exists (select 1 from public.notas_credito_erp n where n.venta_id = old.id and n.estado = 'aceptado') then
    raise exception 'La venta tiene un comprobante electrónico: emite una nota de crédito o comunica su baja antes de anularla' using errcode = '22023';
  end if;
  return new;
end $$;

-- Baja y nota de crédito se excluyen: el comprobante se corrige por una sola vía.
create function privado.impedir_nota_con_baja() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.bajas_cpe_erp b where b.venta_id = new.venta_id and b.estado <> 'rechazado') then
    raise exception 'El comprobante tiene una comunicación de baja: no se emite nota de crédito' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.impedir_nota_con_baja() from public, anon, authenticated, service_role;
create trigger impedir_nota_con_baja before insert on public.notas_credito_erp
  for each row execute function privado.impedir_nota_con_baja();

-- Una venta cuyo comprobante se está dando de baja ya no recibe cobros.
create function privado.impedir_cobro_con_baja() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.bajas_cpe_erp b where b.venta_id = new.venta_id and b.estado <> 'rechazado') then
    raise exception 'La venta tiene una comunicación de baja de su comprobante' using errcode = '22023';
  end if;
  return new;
end $$;
revoke all on function privado.impedir_cobro_con_baja() from public, anon, authenticated, service_role;
create trigger impedir_cobro_con_baja before insert on public.ventas_taller_cobros
  for each row execute function privado.impedir_cobro_con_baja();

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
      ('20261218110000','comunicacion_baja');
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

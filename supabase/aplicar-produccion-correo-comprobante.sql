-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261218150000_correo_comprobante.sql … 20261218150000_correo_comprobante.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.limpiar_intentos_enlace_servicio()') is not null) then
    raise exception 'Falta una migración anterior (20261218140000_limpieza_intentos_enlace). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.estado_correo_comprobante_erp(uuid)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261218150000_correo_comprobante.sql
-- ---------------------------------------------------------------------

-- PT-26.3: envío por correo de la boleta o factura aceptada, con el PDF adjunto, al correo
-- registrado del cliente (y en copia oculta al buzón de archivo que configure el negocio).
-- Igual que el correo de cotización: reserva antes del transporte, nunca reintento automático
-- de un resultado incierto, y sin texto, PDF, destinatario ni respuesta del proveedor en la base.
-- Hasta 3 envíos por comprobante (si el cliente lo pide de nuevo) y nunca dos a la vez.

create table privado.correos_comprobante_erp (
  id uuid primary key,
  cpe_id uuid not null references public.cpe_ventas_erp(id),
  venta_id uuid not null references public.ventas_taller(id),
  operador_id uuid not null references public.perfiles(id),
  sha256_pdf text not null check (sha256_pdf ~ '^[0-9a-f]{64}$'),
  registrada timestamptz not null default clock_timestamp(),
  resuelta timestamptz,
  estado text not null default 'reservado' check (estado in ('reservado','aceptado','incierto')),
  proveedor_id uuid,
  check ((estado = 'aceptado') = (proveedor_id is not null)),
  check ((estado = 'reservado') = (resuelta is null))
);
create unique index correos_comprobante_en_curso on privado.correos_comprobante_erp(cpe_id)
  where estado = 'reservado';
alter table privado.correos_comprobante_erp enable row level security;
revoke all on privado.correos_comprobante_erp from public, anon, authenticated, service_role;

-- Correo registrado del cliente de la venta: el de la visita o, en mostrador, el del cliente
-- con el mismo documento.
create function privado.correo_cliente_venta(p_venta uuid) returns text
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select c.correo from public.ventas_taller v
       join public.visitas vi on vi.id = v.visita_id
       join public.clientes c on c.id = vi.cliente_id
     where v.id = p_venta),
    (select c.correo from public.ventas_taller v
       join public.clientes c on c.documento = v.documento
     where v.id = p_venta and v.visita_id is null and v.documento is not null));
$$;
revoke all on function privado.correo_cliente_venta(uuid) from public, anon, authenticated, service_role;

create function public.estado_correo_comprobante_erp(p_venta uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or coalesce(privado.rol_sistema(), '') not in ('admin','caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'correo', privado.correo_cliente_venta(p_venta),
    'envios', coalesce((select jsonb_agg(jsonb_build_object('estado', e.estado, 'registrada', e.registrada,
        'resuelta', e.resuelta) order by e.registrada desc)
      from privado.correos_comprobante_erp e where e.venta_id = p_venta), '[]'::jsonb));
end $$;

create function public.reservar_correo_comprobante_servicio(
  p_id uuid, p_venta uuid, p_actor uuid, p_correo text, p_sha256 text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_cpe public.cpe_ventas_erp;
begin
  if not exists (select 1 from public.perfiles where id = p_actor and activo and rol in ('admin','caja')
      and not debe_cambiar_password) then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' then
    raise exception 'Solicitud inválida' using errcode = '22023';
  end if;
  perform 1 from public.ventas_taller where id = p_venta and anulada is null for update;
  if not found then raise exception 'Venta no encontrada o anulada' using errcode = '22023'; end if;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta;
  if not found or v_cpe.estado <> 'aceptado' then
    raise exception 'Solo se envía un comprobante aceptado por SUNAT' using errcode = '22023';
  end if;
  if privado.correo_cliente_venta(p_venta) is distinct from p_correo then
    raise exception 'Cambió el destinatario; verifica el correo del cliente' using errcode = '22023';
  end if;
  if exists (select 1 from privado.correos_comprobante_erp where cpe_id = v_cpe.id and estado = 'reservado') then
    raise exception 'Hay un envío en curso; revisa su estado' using errcode = '22023';
  end if;
  if (select count(*) from privado.correos_comprobante_erp where cpe_id = v_cpe.id) >= 3 then
    raise exception 'Este comprobante ya se envió 3 veces; entrégalo por otro medio' using errcode = '22023';
  end if;
  insert into privado.correos_comprobante_erp (id, cpe_id, venta_id, operador_id, sha256_pdf)
  values (p_id, v_cpe.id, p_venta, p_actor, p_sha256);
  return p_id;
end $$;

create function public.resolver_correo_comprobante_servicio(p_id uuid, p_proveedor_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update privado.correos_comprobante_erp set
    estado = case when p_proveedor_id is null then 'incierto' else 'aceptado' end,
    proveedor_id = p_proveedor_id, resuelta = clock_timestamp()
  where id = p_id and estado = 'reservado';
  return found;
end $$;

revoke all on function public.estado_correo_comprobante_erp(uuid),
  public.reservar_correo_comprobante_servicio(uuid, uuid, uuid, text, text),
  public.resolver_correo_comprobante_servicio(uuid, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.estado_correo_comprobante_erp(uuid) to authenticated;
grant execute on function public.reservar_correo_comprobante_servicio(uuid, uuid, uuid, text, text),
  public.resolver_correo_comprobante_servicio(uuid, uuid) to service_role;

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
      ('20261218150000','correo_comprobante');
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

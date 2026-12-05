-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261206000100_cotizaciones_erp.sql … 20261206000100_cotizaciones_erp.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('privado.validar_danos_acta(jsonb)') is not null) then
    raise exception 'Falta una migración anterior (20261204000100_actas_danos). Aplica primero las migraciones previas.';
  end if;
  if to_regclass('public.cotizaciones_erp') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261206000100_cotizaciones_erp.sql
-- ---------------------------------------------------------------------

-- PT-03.1: cabecera y líneas de cotización, con importes calculados en soles.
create sequence privado.cotizaciones_erp_numero_seq;
revoke all on sequence privado.cotizaciones_erp_numero_seq from public, anon, authenticated, service_role;

create table public.cotizaciones_erp (
  id uuid primary key default gen_random_uuid(),
  numero bigint not null default nextval('privado.cotizaciones_erp_numero_seq') check (numero > 0),
  codigo text generated always as ('COT-' || lpad(numero::text, greatest(6, length(numero::text)), '0')) stored,
  version integer not null default 1 check (version > 0),
  origen text not null check (origen in ('taller', 'mostrador')),
  visita_id uuid,
  vehiculo_id uuid,
  cliente_id uuid references public.clientes(id),
  cliente_libre text check (length(cliente_libre) between 2 and 120),
  vendedor_id uuid references public.perfiles(id),
  creada timestamptz not null default now(),
  vence date not null default (now() at time zone 'America/Lima')::date + 7,
  estado text not null default 'borrador'
    check (estado in ('borrador', 'enviada', 'aprobada', 'rechazada', 'vencida', 'convertida')),
  condiciones text not null default '' check (length(condiciones) <= 1000),
  garantia text not null default '' check (length(garantia) <= 500),
  subtotal numeric(12,2) not null default 0 check (subtotal >= 0),
  igv numeric(12,2) not null default 0 check (igv >= 0),
  total numeric(12,2) generated always as (subtotal + igv) stored,
  presupuesto_global boolean not null default false,
  legacy_id text unique,
  rechazada timestamptz,
  motivo_rechazo text,
  solicitud jsonb,
  unique (numero, version),
  foreign key (visita_id, vehiculo_id, cliente_id) references public.visitas(id, vehiculo_id, cliente_id),
  check (
    (origen = 'taller' and visita_id is not null and vehiculo_id is not null
      and cliente_id is not null and cliente_libre is null)
    or (origen = 'mostrador' and visita_id is null and vehiculo_id is null
      and (cliente_id is null) <> (cliente_libre is null))
  ),
  check (not presupuesto_global or origen = 'taller'),
  check ((estado = 'rechazada') = (rechazada is not null))
);

create index cotizaciones_erp_creada_idx on public.cotizaciones_erp (creada desc, id);
create index cotizaciones_erp_visita_idx on public.cotizaciones_erp (visita_id, creada desc, id)
  where visita_id is not null;
create unique index cotizaciones_erp_presupuesto_visita_idx on public.cotizaciones_erp (visita_id)
  where presupuesto_global;

create table public.cotizacion_lineas_erp (
  id uuid primary key default gen_random_uuid(),
  cotizacion_id uuid not null references public.cotizaciones_erp(id),
  orden integer not null check (orden > 0),
  producto_id text references public.productos(legacy_id),
  tipo text check (tipo in ('almacenable', 'servicio')),
  descripcion text not null,
  cantidad numeric(8,3) not null check (cantidad > 0),
  unidad text not null check (length(unidad) between 1 and 12),
  precio_unitario numeric(12,2) not null check (precio_unitario >= 0),
  descuento numeric(12,2) not null default 0 check (descuento >= 0),
  afectacion text not null check (afectacion in ('gravado', 'exonerado')),
  subtotal numeric(12,2) not null,
  igv numeric(12,2) not null,
  total numeric(12,2) not null,
  unique (cotizacion_id, orden),
  check ((producto_id is null) = (tipo is null)),
  check (subtotal >= 0 and igv >= 0 and total = subtotal + igv)
);

alter table public.cotizaciones_erp enable row level security;
alter table public.cotizacion_lineas_erp enable row level security;
revoke all on public.cotizaciones_erp, public.cotizacion_lineas_erp from public, anon, authenticated, service_role;
grant select on public.cotizaciones_erp, public.cotizacion_lineas_erp to authenticated;

create policy cotizaciones_erp_lectura on public.cotizaciones_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'vendedor', 'caja'));
create policy cotizacion_lineas_erp_lectura on public.cotizacion_lineas_erp for select to authenticated
  using (exists (select 1 from public.cotizaciones_erp c where c.id = cotizacion_id));

create function privado.calcular_linea_cotizacion() returns trigger
language plpgsql set search_path = '' as $$
declare
  v_bruto numeric := round(new.cantidad * new.precio_unitario, 2);
  v_total numeric := v_bruto - new.descuento;
begin
  if new.descuento > v_bruto then
    raise exception 'El descuento no puede superar el importe de la línea' using errcode = '22023';
  end if;
  if v_total not between 0 and 9999999999.99 then
    raise exception 'El total de la línea está fuera de rango' using errcode = '22023';
  end if;
  new.total := v_total;
  new.subtotal := case when new.afectacion = 'gravado' then round(v_total / 1.18, 2) else v_total end;
  new.igv := v_total - new.subtotal;
  return new;
end $$;
create trigger calcular_linea_cotizacion before insert or update on public.cotizacion_lineas_erp
  for each row execute function privado.calcular_linea_cotizacion();

create function privado.recalcular_cotizacion(p_id uuid) returns void
language plpgsql set search_path = '' as $$
declare
  v_subtotal numeric;
  v_igv numeric;
begin
  select coalesce(sum(l.subtotal), 0), coalesce(sum(l.igv), 0) into v_subtotal, v_igv
  from public.cotizacion_lineas_erp l where l.cotizacion_id = p_id;
  if v_subtotal + v_igv > 9999999999.99 then
    raise exception 'El total de la cotización está fuera de rango' using errcode = '22023';
  end if;
  update public.cotizaciones_erp set subtotal = v_subtotal, igv = v_igv
  where id = p_id and (subtotal, igv) is distinct from (v_subtotal, v_igv);
end $$;

revoke all on function privado.calcular_linea_cotizacion(), privado.recalcular_cotizacion(uuid)
  from public, anon, authenticated, service_role;

-- Archivar bloquea la tabla anterior antes de copiarla, dentro de la misma transacción.
alter table public.cotizaciones set schema privado;
alter table privado.cotizaciones rename to cotizaciones_historicas;
revoke all on privado.cotizaciones_historicas from public, anon, authenticated, service_role;

with vendedores as (
  select distinct on (a.registro_id) a.registro_id, a.actor_id
  from public.auditoria a join public.perfiles p on p.id = a.actor_id
  where a.tabla = 'cotizaciones' and a.operacion = 'INSERT'
  order by a.registro_id, a.fecha, a.id
)
insert into public.cotizaciones_erp (
  id, legacy_id, origen, visita_id, vehiculo_id, cliente_id, vendedor_id, creada, vence,
  estado, subtotal, igv, presupuesto_global, rechazada, motivo_rechazo
)
select q.id, q.legacy_id, 'taller', q.visita_id, q.vehiculo_id, q.cliente_id, a.actor_id,
  q.creada, (q.creada at time zone 'America/Lima')::date + 7,
  case
    when q.rechazada is not null then 'rechazada'
    when v.estado in ('aprobado', 'en_proceso', 'listo', 'entregado') then 'aprobada'
    else 'enviada'
  end,
  q.subtotal, q.igv, true, q.rechazada, q.motivo_rechazo
from privado.cotizaciones_historicas q
join public.visitas v on v.id = q.visita_id
left join vendedores a on a.registro_id = q.id
order by q.creada, q.id;

-- Con cantidad 1, dividir el total histórico por 1.18 recupera el subtotal al céntimo.
insert into public.cotizacion_lineas_erp (
  cotizacion_id, orden, descripcion, cantidad, unidad, precio_unitario, afectacion
)
select id, 1, descripcion, 1, 'NIU', total, 'gravado' from privado.cotizaciones_historicas;

create trigger auditoria_cotizaciones_erp after insert or update or delete on public.cotizaciones_erp
  for each row execute function privado.registrar_auditoria();
create trigger auditoria_cotizacion_lineas_erp after insert or update or delete on public.cotizacion_lineas_erp
  for each row execute function privado.registrar_auditoria();

alter table public.ventas_taller
  drop constraint ventas_taller_cotizacion_id_fkey,
  add constraint ventas_taller_cotizacion_id_fkey foreign key (cotizacion_id) references public.cotizaciones_erp(id);

-- Contrato de lectura para los PDF y las RPC vigentes del taller. La unión permite FOR SHARE.
create view public.cotizaciones with (security_invoker = true) as
select q.id, q.legacy_id, q.visita_id, q.vehiculo_id, q.cliente_id, q.creada,
  l.descripcion, q.subtotal, q.igv, q.total, q.rechazada, q.motivo_rechazo
from public.cotizaciones_erp q
join public.cotizacion_lineas_erp l on l.cotizacion_id = q.id and l.orden = 1
where q.presupuesto_global;

create or replace view public.cotizaciones_para_venta with (security_invoker = true) as
select q.visita_id, q.descripcion, q.subtotal, q.igv, q.total, q.creada,
  v.placa, c.nombre as cliente
from public.cotizaciones q
join public.visitas vi on vi.id = q.visita_id
join public.vehiculos v on v.id = vi.vehiculo_id
join public.clientes c on c.id = vi.cliente_id
where vi.estado in ('aprobado', 'en_proceso', 'listo', 'entregado') and q.subtotal > 0
  and q.rechazada is null
  and not exists (select 1 from public.ventas_taller vt where vt.visita_id = vi.id and vt.anulada is null);

create view public.resumen_cotizaciones_erp with (security_invoker = true) as
select q.id, q.codigo, q.version, q.origen, q.visita_id, q.creada, q.vence, q.estado,
  q.condiciones, q.garantia, q.subtotal, q.igv, q.total, q.presupuesto_global, q.motivo_rechazo,
  coalesce(c.nombre, q.cliente_libre) as cliente, v.placa, detalle.descripcion, detalle.lineas
from public.cotizaciones_erp q
left join public.clientes c on c.id = q.cliente_id
left join public.vehiculos v on v.id = q.vehiculo_id
cross join lateral (
  select string_agg(l.descripcion, E'\n' order by l.orden) as descripcion,
    coalesce(jsonb_agg(to_jsonb(l) order by l.orden), '[]'::jsonb) as lineas
  from public.cotizacion_lineas_erp l where l.cotizacion_id = q.id
) detalle;

revoke all on public.cotizaciones, public.resumen_cotizaciones_erp from public, anon, authenticated, service_role;
grant select on public.cotizaciones, public.resumen_cotizaciones_erp to authenticated;

create function public.crear_borrador_cotizacion_erp(
  p_id uuid, p_visita uuid, p_cliente uuid, p_cliente_libre text, p_vigencia integer,
  p_condiciones text, p_garantia text, p_lineas jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_existente public.cotizaciones_erp;
  v_nombre text := nullif(btrim(p_cliente_libre), '');
  v_vigencia integer := coalesce(p_vigencia, 7);
  v_condiciones text := btrim(coalesce(p_condiciones, ''));
  v_garantia text := btrim(coalesce(p_garantia, ''));
  v_solicitud jsonb;
  v_linea jsonb;
  v_orden integer;
  v_producto text;
  v_tipo text;
  v_descripcion text;
  v_unidad text;
  v_cantidad numeric;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_id is null or jsonb_typeof(p_lineas) is distinct from 'array' then
    raise exception 'Revisa los datos y el detalle de la cotización' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) not between 1 and 100 then
    raise exception 'Registra entre 1 y 100 líneas de cotización' using errcode = '22023';
  end if;
  if v_vigencia not between 1 and 365 or length(v_condiciones) > 1000 or length(v_garantia) > 500 then
    raise exception 'Revisa la vigencia, las condiciones y la garantía' using errcode = '22023';
  end if;
  if (p_visita is not null and (p_cliente is not null or v_nombre is not null))
    or (p_visita is null and ((p_cliente is null) = (v_nombre is null)))
    or length(v_nombre) not between 2 and 120 then
    raise exception 'Selecciona un cliente o escribe su nombre para mostrador' using errcode = '22023';
  end if;

  v_solicitud := jsonb_build_object('visita', p_visita, 'cliente', p_cliente, 'cliente_libre', v_nombre,
    'vigencia', v_vigencia, 'condiciones', v_condiciones, 'garantia', v_garantia, 'lineas', p_lineas);
  perform pg_advisory_xact_lock(hashtextextended('cotizacion-erp:' || p_id::text, 0));
  select * into v_existente from public.cotizaciones_erp where id = p_id;
  if found then
    if v_existente.vendedor_id = auth.uid() and v_existente.solicitud = v_solicitud then return p_id; end if;
    raise exception 'La solicitud ya corresponde a otra cotización' using errcode = '22023';
  end if;

  if p_visita is not null then
    select * into v_visita from public.visitas where id = p_visita and salida is null
      and estado in ('ingresado', 'cotizado') for share;
    if not found then
      raise exception 'La visita debe estar ingresada o cotizada y seguir abierta' using errcode = '22023';
    end if;
  elsif p_cliente is not null then
    perform 1 from public.clientes where id = p_cliente and activo for share;
    if not found then raise exception 'Selecciona un cliente activo' using errcode = '22023'; end if;
  end if;

  insert into public.cotizaciones_erp (
    id, origen, visita_id, vehiculo_id, cliente_id, cliente_libre, vendedor_id, vence, condiciones, garantia, solicitud
  ) values (
    p_id, case when p_visita is null then 'mostrador' else 'taller' end, p_visita,
    v_visita.vehiculo_id, coalesce(v_visita.cliente_id, p_cliente), v_nombre, auth.uid(),
    (now() at time zone 'America/Lima')::date + v_vigencia, v_condiciones, v_garantia, v_solicitud
  );

  for v_linea, v_orden in select value, ordinality from jsonb_array_elements(p_lineas) with ordinality loop
    v_producto := v_linea->>'producto_id';
    v_tipo := v_linea->>'tipo';
    v_descripcion := btrim(v_linea->>'descripcion');
    v_unidad := btrim(v_linea->>'unidad');
    if jsonb_typeof(v_linea) is distinct from 'object'
      or coalesce(jsonb_typeof(v_linea->'producto_id'), 'null') not in ('null', 'string')
      or (v_producto is null) <> (v_tipo is null)
      or (v_producto is not null and (length(v_producto) not between 1 and 250 or v_tipo not in ('almacenable', 'servicio')))
      or jsonb_typeof(v_linea->'descripcion') is distinct from 'string' or length(v_descripcion) not between 1 and 240
      or v_descripcion !~ '[^[:space:]]'
      or jsonb_typeof(v_linea->'unidad') is distinct from 'string' or length(v_unidad) not between 1 and 12
      or v_unidad !~ '[^[:space:]]'
      or coalesce(v_linea->>'cantidad', '') !~ '^[0-9]{1,5}(\.[0-9]{1,3})?$'
      or coalesce(v_linea->>'precio', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_linea->>'descuento', '') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$'
      or coalesce(v_linea->>'afectacion', '') not in ('gravado', 'exonerado') then
      raise exception 'Revisa la descripción, unidad, cantidad, precio, descuento y afectación de la línea %', v_orden
        using errcode = '22023';
    end if;
    if (v_linea - array['producto_id', 'tipo', 'descripcion', 'unidad', 'cantidad', 'precio', 'descuento', 'afectacion']) <> '{}'::jsonb then
      raise exception 'La línea % contiene datos que no corresponden a una cotización', v_orden using errcode = '22023';
    end if;
    v_cantidad := (v_linea->>'cantidad')::numeric;
    if v_cantidad <= 0 then
      raise exception 'La cantidad de la línea % debe ser mayor que cero', v_orden using errcode = '22023';
    end if;
    if v_producto is not null then
      select btrim(p.nombre), btrim(p.unidad) into v_descripcion, v_unidad from public.productos p
      where p.legacy_id = v_producto and p.tipo = v_tipo and p.activo;
      if not found or length(v_descripcion) not between 1 and 240 or length(v_unidad) not between 1 and 12 then
        raise exception 'El artículo de la línea % ya no está disponible en el catálogo', v_orden using errcode = '22023';
      end if;
    end if;
    insert into public.cotizacion_lineas_erp (
      cotizacion_id, orden, producto_id, tipo, descripcion, cantidad, unidad, precio_unitario, descuento, afectacion
    ) values (
      p_id, v_orden, v_producto, v_tipo, v_descripcion, v_cantidad, v_unidad,
      (v_linea->>'precio')::numeric, (v_linea->>'descuento')::numeric, v_linea->>'afectacion'
    );
  end loop;
  perform privado.recalcular_cotizacion(p_id);
  return p_id;
end $$;

revoke all on function public.crear_borrador_cotizacion_erp(uuid, uuid, uuid, text, integer, text, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.crear_borrador_cotizacion_erp(uuid, uuid, uuid, text, integer, text, text, jsonb)
  to authenticated;

-- El taller sigue usando su presupuesto global hasta que se integre la aprobación por líneas.
create or replace function public.avanzar_visita(p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  visita public.visitas;
  rol text;
  siguiente text;
  km integer;
  asignado uuid;
  garantia integer;
  v_acta jsonb;
  v_cotizacion uuid;
  v_subtotal numeric;
  v_descripcion text;
begin
  rol := coalesce(privado.rol_sistema(), '');
  if rol not in ('admin', 'vendedor', 'mecanico') then
    raise exception 'Operación no autorizada' using errcode = '42501';
  end if;
  select * into strict visita from public.visitas where id = (p->>'id')::uuid for update;
  siguiente := p->>'estado';
  if rol = 'mecanico' and (visita.operador_id is distinct from auth.uid() or siguiente is distinct from 'listo') then
    raise exception 'Operación no autorizada' using errcode = '42501';
  end if;

  if siguiente = 'cotizado' and visita.estado = 'ingresado' then
    v_descripcion := btrim(p->>'descripcion');
    if coalesce(length(v_descripcion), 0) not between 2 and 1000 then
      raise exception 'Descripción inválida' using errcode = '22023';
    end if;
    if coalesce(p->>'subtotal', '') !~ '^[0-9]{1,10}(\.[0-9]+)?$' then
      raise exception 'Revisa el subtotal del presupuesto' using errcode = '22023';
    end if;
    v_subtotal := round((p->>'subtotal')::numeric, 2);
    if v_subtotal > 8474576271.17 then
      raise exception 'El subtotal del presupuesto está fuera de rango' using errcode = '22023';
    end if;
    insert into public.cotizaciones_erp (
      origen, visita_id, vehiculo_id, cliente_id, vendedor_id, estado, presupuesto_global
    ) values ('taller', visita.id, visita.vehiculo_id, visita.cliente_id, auth.uid(), 'enviada', true)
      returning id into v_cotizacion;
    insert into public.cotizacion_lineas_erp (cotizacion_id, orden, descripcion, cantidad, unidad, precio_unitario, afectacion)
    values (v_cotizacion, 1, v_descripcion, 1, 'NIU', round(v_subtotal * 1.18, 2), 'gravado');
    perform privado.recalcular_cotizacion(v_cotizacion);
  elsif siguiente = 'aprobado' and visita.estado = 'cotizado' then
    update public.cotizaciones_erp set estado = 'aprobada'
    where visita_id = visita.id and presupuesto_global and estado = 'enviada';
    if not found then raise exception 'La visita no tiene un presupuesto vigente para aprobar' using errcode = '22023'; end if;
  elsif siguiente = 'en_proceso' and visita.estado = 'aprobado' then
    if coalesce(length(trim(p->>'instrucciones')), 0) not between 2 and 1000 then
      raise exception 'Instrucciones inválidas' using errcode = '22023';
    end if;
    asignado := (p->>'operador_id')::uuid;
    garantia := coalesce((p->>'garantia_dias')::int, 0);
    if not exists(select 1 from public.perfiles p_mech where p_mech.id = asignado and p_mech.activo and p_mech.rol = 'mecanico') then
      raise exception 'Operador inválido' using errcode = '22023';
    end if;
    insert into public.ordenes_trabajo (visita_id, vehiculo_id, cliente_id, operador_id, descripcion, placa, garantia_dias)
    select visita.id, visita.vehiculo_id, visita.cliente_id, asignado, trim(p->>'instrucciones'), v.placa, garantia
    from public.cotizaciones c join public.vehiculos v on v.id = visita.vehiculo_id where c.visita_id = visita.id;
    update public.visitas set operador_id = asignado where id = visita.id;
  elsif siguiente = 'listo' and visita.estado = 'en_proceso' then
    update public.ordenes_trabajo set finalizada = now() where visita_id = visita.id;
  elsif siguiente = 'entregado' and visita.estado = 'listo' then
    km := (p->>'kilometraje')::int;
    if km is null or km < visita.kilometraje then raise exception 'Kilometraje inválido' using errcode = '22023'; end if;
    v_acta := privado.datos_acta(p, 'salida');
    insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, combustible, observaciones,
      revision, firmante_nombre, firmante_documento, firmante_calidad, conforme, observacion_cliente, registrada_por)
    values (visita.id, visita.vehiculo_id, visita.cliente_id, 'salida', km, v_acta->>'combustible', left(coalesce(p->>'observaciones',''),2000),
      v_acta->'revision', v_acta->>'firmante_nombre', v_acta->>'firmante_documento', v_acta->>'firmante_calidad',
      (v_acta->>'conforme')::boolean, v_acta->>'observacion_cliente', auth.uid());
    update public.vehiculos set kilometraje = km where id = visita.vehiculo_id;
    update public.ordenes_trabajo set garantia_hasta = (now() at time zone 'America/Lima')::date + garantia_dias
    where visita_id = visita.id and garantia_dias > 0;
    update public.visitas set salida = now() where id = visita.id;
  else
    raise exception 'Transición inválida' using errcode = '22023';
  end if;
  update public.visitas set estado = siguiente where id = visita.id;
end $$;

create or replace function public.editar_cotizacion(p_visita uuid, p_descripcion text, p_subtotal numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rol text := coalesce(privado.rol_sistema(), '');
  v_visita public.visitas;
  v_cotizacion public.cotizaciones_erp;
  v_descripcion text := btrim(coalesce(p_descripcion, ''));
begin
  if v_rol not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_descripcion) not between 2 and 1000 or p_subtotal is null
    or p_subtotal not between 0 and 8474576271.17 or scale(p_subtotal) > 2 then
    raise exception 'Revisa la descripción y el subtotal' using errcode = '22023';
  end if;
  select * into v_visita from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  select * into v_cotizacion from public.cotizaciones_erp where visita_id = p_visita and presupuesto_global for update;
  if not found or v_cotizacion.rechazada is not null then
    raise exception 'La visita no tiene una cotización vigente' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = p_visita and anulada is null) then
    raise exception 'La cotización ya tiene una venta. Anula la venta para corregirla' using errcode = '22023';
  end if;
  if v_visita.estado not in ('cotizado', 'aprobado') and v_rol <> 'admin' then
    raise exception 'Con el trabajo en curso, solo administración corrige la cotización' using errcode = '42501';
  end if;
  update public.cotizacion_lineas_erp
  set descripcion = v_descripcion, precio_unitario = round(p_subtotal * 1.18, 2)
  where cotizacion_id = v_cotizacion.id and orden = 1;
  perform privado.recalcular_cotizacion(v_cotizacion.id);
  if v_visita.estado = 'aprobado' then
    update public.cotizaciones_erp set estado = 'enviada' where id = v_cotizacion.id;
    update public.visitas set estado = 'cotizado' where id = p_visita;
  end if;
end $$;

create or replace function public.retirar_sin_trabajo(p_visita uuid, p_motivo text, p_kilometraje integer, p_salida jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_visita public.visitas;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_acta jsonb;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(v_motivo) not between 3 and 240 then
    raise exception 'Escribe el motivo del retiro' using errcode = '22023';
  end if;
  v_acta := privado.datos_acta(coalesce(p_salida, '{}'::jsonb), 'salida');
  select * into v_visita from public.visitas where id = p_visita for update;
  if not found then
    raise exception 'Visita no encontrada' using errcode = '22023';
  end if;
  if v_visita.estado not in ('ingresado', 'cotizado', 'aprobado') then
    raise exception 'El vehículo ya tiene trabajo en curso' using errcode = '22023';
  end if;
  if p_kilometraje is null or p_kilometraje < v_visita.kilometraje then
    raise exception 'Kilometraje inválido' using errcode = '22023';
  end if;
  if exists (select 1 from public.ventas_taller where visita_id = p_visita and anulada is null) then
    raise exception 'La visita tiene una venta vigente' using errcode = '22023';
  end if;
  update public.cotizaciones_erp set estado = 'rechazada', rechazada = now(), motivo_rechazo = v_motivo
  where visita_id = p_visita and presupuesto_global and rechazada is null;
  insert into public.actas (visita_id, vehiculo_id, cliente_id, tipo, kilometraje, combustible, observaciones,
    revision, firmante_nombre, firmante_documento, firmante_calidad, conforme, observacion_cliente, registrada_por)
  values (v_visita.id, v_visita.vehiculo_id, v_visita.cliente_id, 'salida', p_kilometraje, v_acta->>'combustible',
    'Retiro sin trabajo: ' || v_motivo, v_acta->'revision', v_acta->>'firmante_nombre',
    v_acta->>'firmante_documento', v_acta->>'firmante_calidad', (v_acta->>'conforme')::boolean,
    v_acta->>'observacion_cliente', auth.uid());
  update public.vehiculos set kilometraje = p_kilometraje where id = v_visita.vehiculo_id;
  update public.visitas set estado = 'entregado', salida = now() where id = p_visita;
end $$;

revoke all on function public.avanzar_visita(jsonb), public.editar_cotizacion(uuid, text, numeric),
  public.retirar_sin_trabajo(uuid, text, integer, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.avanzar_visita(jsonb), public.editar_cotizacion(uuid, text, numeric),
  public.retirar_sin_trabajo(uuid, text, integer, jsonb) to authenticated;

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
      ('20261206000100','cotizaciones_erp');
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

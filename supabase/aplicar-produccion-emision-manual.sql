-- =====================================================================
-- Sefting ERP · migraciones pendientes de producción (1 archivo)
-- 20261219100000_emision_manual_sunat.sql … 20261219100000_emision_manual_sunat.sql
--
-- Cómo usarlo: Supabase → SQL Editor → New query → pegar todo → Run.
-- Corre en UNA transacción: si algo falla, no se aplica nada.
-- Generado desde supabase/migrations; no lo edites a mano.
-- =====================================================================

begin;

do $$
begin
  if not (to_regprocedure('public.estado_correo_comprobante_erp(uuid)') is not null) then
    raise exception 'Falta una migración anterior (20261218150000_correo_comprobante). Aplica primero las migraciones previas.';
  end if;
  if to_regprocedure('public.registrar_emision_manual_erp(uuid,text,integer,date)') is not null then
    raise exception 'Estas migraciones ya se aplicaron (al menos en parte). Revisa la pantalla Diagnóstico antes de continuar.';
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 20261219100000_emision_manual_sunat.sql
-- ---------------------------------------------------------------------

-- PT-14.5 · Dos modos de emisión: manual en el portal de SUNAT o por proveedor (PSE/OSE).
--   · modo_emision en parametros_erp lo elige administración. «manual» no necesita contrato ni
--     variables del servidor; «proveedor» es el flujo que ya existía.
--   · Modo manual: 1) se prepara la boleta o factura en el ERP (queda pendiente, sin número
--     fiscal); 2) la persona la emite en SUNAT con su Clave SOL; 3) registra aquí la serie, el
--     número y la fecha que dio SUNAT. Recién ahí existe el comprobante en cpe_ventas_erp, con
--     proveedor «manual» para distinguirlo siempre de lo confirmado por un proveedor.
--   · El ERP no puede verificar ante SUNAT lo registrado a mano: queda auditado quién lo hizo.
--   · SUNAT numera con series E001 (facturas) y EB01 (boletas) lo emitido en su portal.
--   · declaracion_mensual_erp: todas las ventas del mes (General) frente a lo emitido
--     (Declaración), con el IGV y el pago a cuenta de renta estimados.

alter table public.parametros_erp
  add column modo_emision text not null default 'manual' check (modo_emision in ('manual', 'proveedor')),
  add column tasa_renta_mensual numeric(5,2) check (tasa_renta_mensual between 0 and 30);

-- ---------------------------------------------------------------- Series del portal de SUNAT
alter table public.series_cpe_erp drop constraint series_cpe_erp_serie_check;
alter table public.series_cpe_erp add constraint series_cpe_erp_serie_check
  check (serie ~ '^([BF][A-Z0-9]{3}|E[0-9]{3}|EB[0-9]{2})$');
alter table public.cpe_ventas_erp drop constraint cpe_ventas_erp_check2;
alter table public.cpe_ventas_erp add constraint cpe_ventas_erp_check2 check (
  (tipo = 'factura' and (serie like 'F%' or (proveedor is not distinct from 'manual' and serie ~ '^E[0-9]{3}$')))
  or (tipo = 'boleta' and (serie like 'B%' or (proveedor is not distinct from 'manual' and serie ~ '^EB[0-9]{2}$'))));
alter table public.cpe_ventas_erp drop constraint cpe_ventas_erp_proveedor_check;
alter table public.cpe_ventas_erp add constraint cpe_ventas_erp_proveedor_check
  check (proveedor in ('simulado', 'pse', 'manual'));
alter table public.notas_credito_erp drop constraint notas_credito_erp_serie_check;
alter table public.notas_credito_erp add constraint notas_credito_erp_serie_check
  check (serie ~ '^([BF][A-Z0-9]{3}|E[0-9]{3}|EB[0-9]{2})$');
alter table public.notas_credito_erp drop constraint notas_credito_erp_check;
alter table public.notas_credito_erp add constraint notas_credito_erp_check check (
  (tipo_afectado = 'factura' and (serie like 'F%' or (proveedor is not distinct from 'manual' and serie ~ '^E[0-9]{3}$')))
  or (tipo_afectado = 'boleta' and (serie like 'B%' or (proveedor is not distinct from 'manual' and serie ~ '^EB[0-9]{2}$'))));
alter table public.notas_credito_erp drop constraint notas_credito_erp_proveedor_check;
alter table public.notas_credito_erp add constraint notas_credito_erp_proveedor_check
  check (proveedor in ('simulado', 'pse', 'manual'));

-- ---------------------------------------------------------------- Comprobantes por emitir
create table public.emisiones_manuales_erp (
  id uuid primary key default gen_random_uuid(),
  venta_id uuid not null references public.ventas_taller(id),
  tipo text not null check (tipo in ('boleta', 'factura')),
  receptor text not null check (length(receptor) between 2 and 120),
  documento text not null check ((tipo = 'factura' and documento ~ '^[0-9]{11}$') or (tipo = 'boleta' and documento ~ '^[0-9]{8}$')),
  direccion text not null check (length(direccion) <= 200 and (tipo <> 'factura' or length(direccion) >= 3)),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'registrada', 'cancelada')),
  motivo_cancelacion text check (length(btrim(motivo_cancelacion)) between 3 and 240),
  creado_por uuid not null references public.perfiles(id),
  creada timestamptz not null default now(),
  actualizada timestamptz not null default now(),
  check ((estado = 'cancelada') = (motivo_cancelacion is not null))
);
create unique index emisiones_manuales_erp_vigente on public.emisiones_manuales_erp(venta_id)
  where estado <> 'cancelada';
alter table public.emisiones_manuales_erp enable row level security;
revoke all on public.emisiones_manuales_erp from public, anon, authenticated, service_role;
grant select on public.emisiones_manuales_erp to authenticated;
create policy leer_emisiones_manuales on public.emisiones_manuales_erp for select to authenticated
  using ((select privado.rol_sistema()) in ('admin', 'caja'));
create trigger auditoria_emisiones_manuales after insert or update or delete on public.emisiones_manuales_erp
  for each row execute function privado.registrar_auditoria();

-- ---------------------------------------------------------------- Modo de emisión
create function public.modo_emision_cpe_erp() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'modo', (select p.modo_emision from public.parametros_erp p),
    'pendientes', (select count(*) from public.emisiones_manuales_erp e where e.estado = 'pendiente'));
end $$;

create function public.cambiar_modo_emision_cpe_erp(p_modo text) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_modo, '') not in ('manual', 'proveedor') then
    raise exception 'Elige el modo de emisión: manual o proveedor' using errcode = '22023';
  end if;
  update public.parametros_erp set modo_emision = p_modo, actualizado = now(), actualizado_por = auth.uid()
  where unica and modo_emision <> p_modo;
  return p_modo;
end $$;

-- La tasa la indica el contador según el régimen: el ERP no la supone.
create function public.guardar_tasa_renta_erp(p_tasa numeric) returns numeric
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if p_tasa is not null and (p_tasa < 0 or p_tasa > 30 or p_tasa <> round(p_tasa, 2)) then
    raise exception 'La tasa de renta va de 0 a 30 %%, con dos decimales' using errcode = '22023';
  end if;
  update public.parametros_erp set tasa_renta_mensual = p_tasa, actualizado = now(), actualizado_por = auth.uid()
  where unica;
  return p_tasa;
end $$;

-- ---------------------------------------------------------------- Preparar, cancelar y registrar
create function privado.validar_numeracion_manual(p_tipo text, p_serie text, p_numero integer, p_fecha date, p_minima date)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_tipo = 'factura' and coalesce(p_serie, '') !~ '^(F[A-Z0-9]{3}|E[0-9]{3})$' then
    raise exception 'La serie de una factura empieza con E (portal de SUNAT, ej. E001) o con F' using errcode = '22023';
  elsif p_tipo = 'boleta' and coalesce(p_serie, '') !~ '^(B[A-Z0-9]{3}|EB[0-9]{2})$' then
    raise exception 'La serie de una boleta empieza con EB (portal de SUNAT, ej. EB01) o con B' using errcode = '22023';
  end if;
  if p_numero is null or p_numero not between 1 and 99999999 then
    raise exception 'Escribe el número que dio SUNAT (1 a 99999999)' using errcode = '22023';
  end if;
  if p_fecha is null or p_fecha > (now() at time zone 'America/Lima')::date then
    raise exception 'La fecha de emisión no puede ser futura' using errcode = '22023';
  end if;
  if p_fecha < p_minima then
    raise exception 'La fecha de emisión es anterior a la permitida (%): revisa el comprobante', to_char(p_minima, 'DD/MM/YYYY') using errcode = '22023';
  end if;
end $$;

create function privado.reservar_numero_manual(p_serie text, p_numero integer) returns void
language sql security definer set search_path = '' as $$
  insert into public.series_cpe_erp as s (ambiente, serie, siguiente)
  values ('produccion', p_serie, p_numero + 1)
  on conflict (ambiente, serie) do update set siguiente = greatest(s.siguiente, excluded.siguiente);
$$;

create function public.preparar_emision_manual_erp(
  p_venta uuid, p_tipo text, p_receptor text, p_documento text, p_direccion text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cobrado numeric;
  v_receptor text := regexp_replace(btrim(coalesce(p_receptor, '')), '\s+', ' ', 'g');
  v_documento text := btrim(coalesce(p_documento, ''));
  v_direccion text := btrim(coalesce(p_direccion, ''));
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if (select p.modo_emision from public.parametros_erp p) is distinct from 'manual' then
    raise exception 'La emisión está en modo proveedor: cámbiala en Configuración → Facturación electrónica' using errcode = '22023';
  end if;
  if coalesce(p_tipo, '') not in ('boleta', 'factura') then
    raise exception 'Elige boleta o factura' using errcode = '22023';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found or v_venta.anulada is not null then
    raise exception 'La venta debe estar vigente' using errcode = '22023';
  end if;
  if not p_tipo = any(privado.comprobantes_permitidos(privado.regimen_vigente())) then
    raise exception 'Con Nuevo RUS no se emiten facturas: emite una boleta' using errcode = '22023';
  end if;
  if exists (select 1 from privado.devoluciones_parciales_erp d where d.venta_id = p_venta) then
    raise exception 'La venta tiene una devolución parcial: consulta al contador cómo emitir su comprobante' using errcode = '22023';
  end if;
  v_cobrado := coalesce((select sum(importe) from public.ventas_taller_cobros where venta_id = p_venta), 0);
  if v_venta.forma_pago = 'credito' and p_tipo <> 'factura' then
    raise exception 'La venta es al crédito: emite factura, o cámbiala a contado' using errcode = '22023';
  elsif v_venta.forma_pago = 'credito' and v_cobrado >= v_venta.total then
    raise exception 'La venta ya está pagada: cámbiala a contado antes de emitir' using errcode = '22023';
  elsif v_venta.forma_pago <> 'credito' and v_cobrado <> v_venta.total then
    raise exception 'La venta debe estar vigente y pagada por completo' using errcode = '22023';
  end if;
  if length(v_receptor) not between 2 and 120 then
    raise exception 'Escribe el nombre o la razón social (2 a 120 caracteres)' using errcode = '22023';
  end if;
  if p_tipo = 'factura' and (v_documento !~ '^[0-9]{11}$' or length(v_direccion) not between 3 and 200) then
    raise exception 'La factura necesita RUC de 11 dígitos y dirección fiscal' using errcode = '22023';
  end if;
  if p_tipo = 'boleta' and (v_documento !~ '^[0-9]{8}$' or length(v_direccion) > 200) then
    raise exception 'La boleta necesita DNI de 8 dígitos (00000000 si el cliente no se identifica)' using errcode = '22023';
  end if;
  if p_tipo = 'boleta' and v_documento = '00000000' and v_venta.total > 700 then
    raise exception 'Una boleta de más de S/ 700 necesita el DNI del cliente' using errcode = '22023';
  end if;
  if exists (select 1 from public.cpe_ventas_erp c where c.venta_id = p_venta) then
    raise exception 'La venta ya tiene un comprobante' using errcode = '22023';
  end if;
  update public.emisiones_manuales_erp set tipo = p_tipo, receptor = v_receptor, documento = v_documento,
    direccion = v_direccion, actualizada = now()
  where venta_id = p_venta and estado = 'pendiente' returning id into v_id;
  if v_id is null then
    insert into public.emisiones_manuales_erp (venta_id, tipo, receptor, documento, direccion, creado_por)
    values (p_venta, p_tipo, v_receptor, v_documento, v_direccion, auth.uid()) returning id into v_id;
  end if;
  return v_id;
end $$;

create function public.cancelar_emision_manual_erp(p_venta uuid, p_motivo text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_motivo, ''))) not between 3 and 240 then
    raise exception 'Escribe el motivo (3 a 240 caracteres)' using errcode = '22023';
  end if;
  perform 1 from public.ventas_taller where id = p_venta for update;
  update public.emisiones_manuales_erp set estado = 'cancelada', motivo_cancelacion = btrim(p_motivo), actualizada = now()
  where venta_id = p_venta and estado = 'pendiente';
  if not found then
    raise exception 'La venta no tiene un comprobante pendiente de emitir' using errcode = '22023';
  end if;
  return true;
end $$;

create function public.registrar_emision_manual_erp(p_venta uuid, p_serie text, p_numero integer, p_fecha date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_emision public.emisiones_manuales_erp;
  v_cpe public.cpe_ventas_erp;
  v_serie text := upper(btrim(coalesce(p_serie, '')));
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found or v_venta.anulada is not null then
    raise exception 'La venta debe estar vigente' using errcode = '22023';
  end if;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta;
  if found then
    if v_cpe.proveedor = 'manual' and v_cpe.serie = v_serie and v_cpe.numero = p_numero and v_cpe.fecha_emision = p_fecha then
      return v_cpe.id;
    end if;
    raise exception 'La venta ya tiene un comprobante' using errcode = '22023';
  end if;
  select * into v_emision from public.emisiones_manuales_erp where venta_id = p_venta and estado = 'pendiente';
  if not found then
    raise exception 'Prepara primero el comprobante' using errcode = '22023';
  end if;
  perform privado.validar_numeracion_manual(v_emision.tipo, v_serie, p_numero, p_fecha,
    (v_venta.registrada at time zone 'America/Lima')::date - 7);
  perform privado.reservar_numero_manual(v_serie, p_numero);
  begin
    insert into public.cpe_ventas_erp (venta_id, ambiente, tipo, serie, numero, estado, receptor, documento,
      direccion, fecha_emision, creado_por, codigo, mensaje, proveedor)
    values (p_venta, 'produccion', v_emision.tipo, v_serie, p_numero, 'aceptado', v_emision.receptor,
      v_emision.documento, v_emision.direccion, p_fecha, auth.uid(), '0',
      'Emitido en el portal de SUNAT y registrado a mano', 'manual')
    returning id into v_id;
  exception when unique_violation then
    raise exception 'El comprobante %-% ya está registrado en otra venta', v_serie, p_numero using errcode = '22023';
  end;
  update public.emisiones_manuales_erp set estado = 'registrada', actualizada = now() where id = v_emision.id;
  return v_id;
end $$;

-- Corrige un dato mal copiado; el valor anterior queda en la auditoría.
create function public.corregir_emision_manual_erp(p_venta uuid, p_serie text, p_numero integer, p_fecha date, p_motivo text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_serie text := upper(btrim(coalesce(p_serie, '')));
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_motivo, ''))) not between 3 and 200 then
    raise exception 'Escribe el motivo de la corrección (3 a 200 caracteres)' using errcode = '22023';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta for update;
  if v_cpe.id is null or v_cpe.proveedor is distinct from 'manual' or v_cpe.estado <> 'aceptado' then
    raise exception 'Solo se corrige un comprobante registrado a mano' using errcode = '22023';
  end if;
  if exists (select 1 from public.notas_credito_erp n where n.venta_id = p_venta) then
    raise exception 'El comprobante ya tiene una nota de crédito: no se corrige' using errcode = '22023';
  end if;
  perform privado.validar_numeracion_manual(v_cpe.tipo, v_serie, p_numero, p_fecha,
    (v_venta.registrada at time zone 'America/Lima')::date - 7);
  perform privado.reservar_numero_manual(v_serie, p_numero);
  begin
    update public.cpe_ventas_erp set serie = v_serie, numero = p_numero, fecha_emision = p_fecha,
      mensaje = 'Registrado a mano y corregido: ' || btrim(p_motivo), actualizada = now()
    where id = v_cpe.id;
  exception when unique_violation then
    raise exception 'El comprobante %-% ya está registrado en otra venta', v_serie, p_numero using errcode = '22023';
  end;
  return true;
end $$;

-- Nota de crédito total emitida en el portal de SUNAT.
create function public.registrar_nota_credito_manual_erp(
  p_venta uuid, p_tipo_nota text, p_motivo text, p_serie text, p_numero integer, p_fecha date
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_venta public.ventas_taller;
  v_cpe public.cpe_ventas_erp;
  v_serie text := upper(btrim(coalesce(p_serie, '')));
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_id uuid;
begin
  if privado.rol_sistema() is distinct from 'admin' then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if coalesce(p_tipo_nota, '') not in ('01', '02', '06') or length(v_motivo) not between 3 and 240 then
    raise exception 'Elige el tipo de nota y escribe el motivo' using errcode = '22023';
  end if;
  select * into v_venta from public.ventas_taller where id = p_venta for update;
  if not found or v_venta.anulada is not null then
    raise exception 'La venta debe estar vigente' using errcode = '22023';
  end if;
  select * into v_cpe from public.cpe_ventas_erp where venta_id = p_venta;
  if not found or v_cpe.proveedor is distinct from 'manual' or v_cpe.estado <> 'aceptado' then
    raise exception 'Solo se registra la nota de un comprobante emitido a mano' using errcode = '22023';
  end if;
  if exists (select 1 from public.notas_credito_erp n where n.venta_id = p_venta) then
    raise exception 'La venta ya tiene una nota de crédito' using errcode = '22023';
  end if;
  perform privado.validar_numeracion_manual(v_cpe.tipo, v_serie, p_numero, p_fecha, v_cpe.fecha_emision);
  perform privado.reservar_numero_manual(v_serie, p_numero);
  begin
    insert into public.notas_credito_erp (venta_id, cpe_id, ambiente, tipo_afectado, serie, numero, tipo_nota,
      motivo, estado, fecha_emision, creado_por, codigo, mensaje, proveedor)
    values (p_venta, v_cpe.id, 'produccion', v_cpe.tipo, v_serie, p_numero, p_tipo_nota, v_motivo, 'aceptado',
      p_fecha, auth.uid(), '0', 'Emitida en el portal de SUNAT y registrada a mano', 'manual')
    returning id into v_id;
  exception when unique_violation then
    raise exception 'La nota %-% ya está registrada en otra venta', v_serie, p_numero using errcode = '22023';
  end;
  return v_id;
end $$;

-- ---------------------------------------------------------------- Los dos modos no se mezclan
-- Evita emitir dos veces la misma venta y enviar a un proveedor notas de algo que no emitió.
create function privado.separar_modos_emision() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'ventas_taller' then
    if to_jsonb(new)->>'anulada' is not null and to_jsonb(old)->>'anulada' is null and exists (
      select 1 from public.emisiones_manuales_erp e where e.venta_id = new.id and e.estado = 'pendiente') then
      raise exception 'La venta tiene un comprobante por emitir en SUNAT: regístralo o cancélalo antes de anularla' using errcode = '22023';
    end if;
  elsif to_jsonb(new)->>'proveedor' is distinct from 'manual' then
    if tg_table_name = 'cpe_ventas_erp' then
      if exists (select 1 from public.emisiones_manuales_erp e
        where e.venta_id = (to_jsonb(new)->>'venta_id')::uuid and e.estado = 'pendiente') then
        raise exception 'La venta tiene un comprobante por emitir a mano: regístralo o cancélalo primero' using errcode = '22023';
      end if;
    elsif exists (select 1 from public.cpe_ventas_erp c
      where c.venta_id = (to_jsonb(new)->>'venta_id')::uuid and c.proveedor = 'manual') then
      raise exception 'El comprobante se emitió en el portal de SUNAT: corrígelo allí y registra la nota de crédito en la venta' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;
create trigger separar_modos_emision before update of anulada on public.ventas_taller
  for each row execute function privado.separar_modos_emision();
create trigger separar_modos_emision before insert on public.cpe_ventas_erp
  for each row execute function privado.separar_modos_emision();
create trigger separar_modos_emision before insert on public.notas_credito_erp
  for each row execute function privado.separar_modos_emision();
create trigger separar_modos_emision before insert on public.notas_credito_parciales_erp
  for each row execute function privado.separar_modos_emision();
create trigger separar_modos_emision before insert on public.bajas_cpe_erp
  for each row execute function privado.separar_modos_emision();

-- ---------------------------------------------------------------- General y Declaración
-- General: todas las ventas vigentes registradas en el mes, netas de devoluciones parciales.
-- Declaración: comprobantes emitidos con fecha del mes menos las notas de crédito del mes.
-- El IGV de compras solo cuenta órdenes con RUC y comprobante del proveedor. Todo es estimado:
-- la declaración la define el contador.
create function public.declaracion_mensual_erp(p_periodo text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_desde timestamptz;
  v_hasta timestamptz;
  v_inicio date;
  v_regimen text;
  v_tasa numeric;
  v_filas jsonb;
  v_base numeric;
  v_igv numeric;
  v_total numeric;
  v_boletas integer;
  v_facturas integer;
  v_notas integer;
  v_credito numeric;
  v_compras_sin integer;
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'caja') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  v_inicio := privado.periodo_inicio(p_periodo);
  v_desde := v_inicio::timestamp at time zone 'America/Lima';
  v_hasta := (v_inicio + interval '1 month')::timestamp at time zone 'America/Lima';
  v_regimen := privado.regimen_en(v_inicio);
  select p.tasa_renta_mensual into v_tasa from public.parametros_erp p;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', f.id, 'numero', f.numero, 'fecha', f.fecha, 'cliente', f.cliente, 'documento', f.documento,
    'base', f.base, 'igv', f.igv, 'total', f.total, 'situacion', f.situacion, 'comprobante', f.comprobante
  ) order by f.numero desc), '[]'::jsonb) into v_filas
  from (
    select v.id, v.numero, (v.registrada at time zone 'America/Lima')::date as fecha, v.cliente, v.documento,
      v.subtotal - coalesce(d.base, 0) as base, v.igv - coalesce(d.igv, 0) as igv,
      v.total - coalesce(d.base + d.igv, 0) as total,
      case
        when n.id is not null then 'anulado'
        when c.estado = 'aceptado' and c.ambiente = 'produccion' then 'emitido'
        when c.estado in ('preparado', 'enviando', 'pendiente', 'incierto') and c.ambiente = 'produccion' then 'en_tramite'
        when e.id is not null then 'por_emitir'
        else 'interno' end as situacion,
      case when c.estado = 'aceptado' and c.ambiente = 'produccion'
        then initcap(c.tipo) || ' ' || c.serie || '-' || c.numero
        when e.id is not null then initcap(e.tipo) end as comprobante
    from public.ventas_taller v
    left join public.cpe_ventas_erp c on c.venta_id = v.id
    left join public.notas_credito_erp n on n.venta_id = v.id and n.ambiente = 'produccion' and n.estado = 'aceptado'
    left join public.emisiones_manuales_erp e on e.venta_id = v.id and e.estado = 'pendiente'
    left join lateral (
      select sum(x.base_cent)::numeric / 100 as base, sum(x.igv_cent)::numeric / 100 as igv
      from privado.devoluciones_parciales_erp x where x.venta_id = v.id
    ) d on true
    where v.anulada is null and v.registrada >= v_desde and v.registrada < v_hasta
  ) f;

  select coalesce(sum(x.signo * x.base), 0), coalesce(sum(x.signo * x.igv), 0), coalesce(sum(x.signo * x.total), 0),
    count(*) filter (where x.clase = 'boleta'), count(*) filter (where x.clase = 'factura'),
    count(*) filter (where x.clase = 'nota')
  into v_base, v_igv, v_total, v_boletas, v_facturas, v_notas
  from (
    select c.tipo as clase, 1 as signo, v.subtotal as base, v.igv, v.total, c.fecha_emision
    from public.cpe_ventas_erp c join public.ventas_taller v on v.id = c.venta_id
    where c.ambiente = 'produccion' and c.estado = 'aceptado'
    union all
    select 'nota', -1, v.subtotal, v.igv, v.total, n.fecha_emision
    from public.notas_credito_erp n join public.ventas_taller v on v.id = n.venta_id
    where n.ambiente = 'produccion' and n.estado = 'aceptado'
    union all
    select 'nota', -1, p.base, p.igv, p.total, p.fecha_emision
    from public.notas_credito_parciales_erp p
    where p.ambiente = 'produccion' and p.estado = 'aceptado'
  ) x
  where x.fecha_emision >= v_inicio and x.fecha_emision < (v_inicio + interval '1 month')::date;

  select coalesce(sum(c.total - round(c.total / 1.18, 2)) filter (where p.ruc is not null and c.referencia_proveedor is not null), 0),
    count(*) filter (where p.ruc is null or c.referencia_proveedor is null)
  into v_credito, v_compras_sin
  from public.compras_erp c join public.proveedores_erp p on p.id = c.proveedor_id
  where c.recibida_en >= v_desde and c.recibida_en < v_hasta and c.anulada is null;

  return jsonb_build_object(
    'periodo', p_periodo, 'regimen', v_regimen, 'tasa_renta', v_tasa,
    'general', (select jsonb_build_object(
        'cantidad', count(*), 'base', coalesce(sum((f->>'base')::numeric), 0),
        'igv', coalesce(sum((f->>'igv')::numeric), 0), 'total', coalesce(sum((f->>'total')::numeric), 0),
        'sin_emitir', count(*) filter (where f->>'situacion' in ('interno', 'por_emitir', 'en_tramite')),
        'total_sin_emitir', coalesce(sum((f->>'total')::numeric) filter (where f->>'situacion' in ('interno', 'por_emitir', 'en_tramite')), 0))
      from jsonb_array_elements(v_filas) f),
    'declaracion', jsonb_build_object('boletas', v_boletas, 'facturas', v_facturas, 'notas', v_notas,
      'base', v_base, 'igv', v_igv, 'total', v_total, 'igv_compras', v_credito, 'compras_sin_comprobante', v_compras_sin,
      'igv_resultado', case when v_regimen is distinct from 'NRUS' then v_igv - v_credito end,
      'renta', case when v_regimen is distinct from 'NRUS' then round(greatest(v_base, 0) * v_tasa / 100, 2) end),
    'filas', v_filas);
end $$;

revoke all on function privado.validar_numeracion_manual(text, text, integer, date, date),
  privado.reservar_numero_manual(text, integer), privado.separar_modos_emision(),
  public.modo_emision_cpe_erp(), public.cambiar_modo_emision_cpe_erp(text), public.guardar_tasa_renta_erp(numeric),
  public.preparar_emision_manual_erp(uuid, text, text, text, text),
  public.cancelar_emision_manual_erp(uuid, text),
  public.registrar_emision_manual_erp(uuid, text, integer, date),
  public.corregir_emision_manual_erp(uuid, text, integer, date, text),
  public.registrar_nota_credito_manual_erp(uuid, text, text, text, integer, date),
  public.declaracion_mensual_erp(text)
  from public, anon, authenticated, service_role;
grant execute on function public.modo_emision_cpe_erp(), public.cambiar_modo_emision_cpe_erp(text),
  public.guardar_tasa_renta_erp(numeric),
  public.preparar_emision_manual_erp(uuid, text, text, text, text),
  public.cancelar_emision_manual_erp(uuid, text),
  public.registrar_emision_manual_erp(uuid, text, integer, date),
  public.corregir_emision_manual_erp(uuid, text, integer, date, text),
  public.registrar_nota_credito_manual_erp(uuid, text, text, text, integer, date),
  public.declaracion_mensual_erp(text) to authenticated;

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
      ('20261219100000','emision_manual_sunat');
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

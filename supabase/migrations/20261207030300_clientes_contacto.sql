-- PT-27.1 · Datos de contacto y etiquetas del cliente.
--   · clientes: whatsapp (celular peruano guardado con prefijo 51: 519XXXXXXXX), correo,
--     direccion, notas_internas y etiquetas (frecuente, flota, moroso y las que se creen).
--   · actualizar_contacto_cliente valida y normaliza; actualizar_cliente (nombre, documento,
--     teléfono, estado) no cambia. Las columnas nuevas quedan auditadas por el trigger existente.

alter table public.clientes
  add column whatsapp text,
  add column correo text,
  add column direccion text,
  add column notas_internas text,
  add column etiquetas text[] not null default '{}',
  add constraint clientes_contacto check (
    (whatsapp is null or whatsapp ~ '^519[0-9]{8}$')
    and (correo is null or (length(correo) <= 120 and correo ~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$'))
    and (direccion is null or length(direccion) between 3 and 200)
    and (notas_internas is null or length(notas_internas) between 1 and 1000)
    and cardinality(etiquetas) <= 10
  );
create index clientes_etiquetas_idx on public.clientes using gin (etiquetas);

-- Etiquetas en minúsculas, sin repetir, de 2 a 30 letras, números, espacios o guiones.
create function privado.normalizar_etiquetas(p text[]) returns text[]
language plpgsql immutable set search_path = '' as $$
declare
  v_resultado text[] := '{}';
  v_etiqueta text;
begin
  foreach v_etiqueta in array coalesce(p, '{}') loop
    v_etiqueta := lower(regexp_replace(btrim(coalesce(v_etiqueta, '')), '\s+', ' ', 'g'));
    continue when v_etiqueta = '';
    if v_etiqueta !~ '^[a-z0-9áéíóúüñ][a-z0-9áéíóúüñ -]{1,29}$' then
      raise exception 'Etiqueta inválida: usa de 2 a 30 letras, números o guiones' using errcode = '22023';
    end if;
    if not v_etiqueta = any (v_resultado) then
      v_resultado := v_resultado || v_etiqueta;
    end if;
  end loop;
  if cardinality(v_resultado) > 10 then
    raise exception 'Asigna hasta 10 etiquetas por cliente' using errcode = '22023';
  end if;
  return v_resultado;
end $$;
revoke all on function privado.normalizar_etiquetas(text[]) from public, anon, authenticated, service_role;

create function public.actualizar_contacto_cliente(
  p_id uuid, p_whatsapp text, p_correo text, p_direccion text, p_notas text, p_etiquetas text[]
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_whatsapp text := regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g');
  v_correo text := lower(nullif(btrim(coalesce(p_correo, '')), ''));
  v_direccion text := nullif(btrim(coalesce(p_direccion, '')), '');
  v_notas text := nullif(btrim(coalesce(p_notas, '')), '');
begin
  if coalesce(privado.rol_sistema(), '') not in ('admin', 'vendedor') then
    raise exception 'Acceso denegado' using errcode = '42501';
  end if;
  if not exists (select 1 from public.clientes where id = p_id) then
    raise exception 'Cliente no encontrado' using errcode = '22023';
  end if;
  if v_whatsapp ~ '^9[0-9]{8}$' then
    v_whatsapp := '51' || v_whatsapp;
  end if;
  if v_whatsapp <> '' and v_whatsapp !~ '^519[0-9]{8}$' then
    raise exception 'WhatsApp inválido: escribe el celular de 9 dígitos con el prefijo 51' using errcode = '22023';
  end if;
  if v_correo is not null and (length(v_correo) > 120 or v_correo !~ '^[^@[:space:]]+@[^@[:space:]]+\.[a-z]{2,}$') then
    raise exception 'Correo inválido' using errcode = '22023';
  end if;
  if length(v_direccion) not between 3 and 200 then
    raise exception 'La dirección debe tener de 3 a 200 caracteres' using errcode = '22023';
  end if;
  if length(v_notas) > 1000 then
    raise exception 'Las notas internas admiten hasta 1000 caracteres' using errcode = '22023';
  end if;
  update public.clientes set
    whatsapp = nullif(v_whatsapp, ''),
    correo = v_correo,
    direccion = v_direccion,
    notas_internas = v_notas,
    etiquetas = privado.normalizar_etiquetas(p_etiquetas)
  where id = p_id;
end $$;

-- Etiquetas en uso, para el filtro del listado.
create function public.etiquetas_clientes() returns table(etiqueta text, clientes bigint)
language sql stable security definer set search_path = '' as $$
  select e, count(*) from public.clientes c, unnest(c.etiquetas) e
  where privado.rol_sistema() in ('admin', 'vendedor', 'caja')
  group by e order by e
$$;

revoke all on function public.actualizar_contacto_cliente(uuid, text, text, text, text, text[]),
  public.etiquetas_clientes() from public, anon, authenticated, service_role;
grant execute on function public.actualizar_contacto_cliente(uuid, text, text, text, text, text[]),
  public.etiquetas_clientes() to authenticated;

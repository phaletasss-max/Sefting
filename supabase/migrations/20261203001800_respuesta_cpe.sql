-- Guarda el mensaje y el hash que devuelve el proveedor electrónico (PSE/OSE) y permite
-- registrar respuestas completas. Igual que registrar_estado_cpe, solo lo ejecuta el servidor
-- con la clave de servicio: ningún usuario puede marcar un comprobante como aceptado por su cuenta.

alter table public.cpe_ventas_erp
  add column mensaje text check (length(mensaje) <= 500),
  add column hash text check (length(hash) <= 200),
  add column proveedor text check (proveedor in ('simulado', 'pse'));

create function public.registrar_respuesta_cpe(
  p_id uuid, p_estado text, p_codigo text, p_mensaje text, p_hash text,
  p_pdf text, p_xml text, p_cdr text, p_proveedor text
) returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_cpe public.cpe_ventas_erp;
begin
  if coalesce(p_estado, '') not in ('pendiente', 'incierto', 'aceptado', 'rechazado')
     or (p_estado = 'aceptado' and p_codigo is distinct from '0')
     or coalesce(p_proveedor, '') not in ('simulado', 'pse') then
    raise exception 'Estado fiscal inválido' using errcode = '22023';
  end if;
  select * into v_cpe from public.cpe_ventas_erp where id = p_id for update;
  if not found or v_cpe.estado not in ('enviando', 'pendiente', 'incierto') then
    return false;
  end if;
  -- Un comprobante simulado nunca puede quedar como aceptado en producción.
  if p_proveedor = 'simulado' and v_cpe.ambiente <> 'pruebas' then
    raise exception 'El modo simulado solo opera en el ambiente de pruebas' using errcode = '22023';
  end if;
  update public.cpe_ventas_erp set
    estado = p_estado,
    codigo = left(p_codigo, 24),
    mensaje = left(nullif(btrim(p_mensaje), ''), 500),
    hash = case when p_estado = 'aceptado' then left(p_hash, 200) end,
    pdf = case when p_estado = 'aceptado' then left(p_pdf, 2048) end,
    xml = case when p_estado = 'aceptado' then left(p_xml, 2048) end,
    cdr = case when p_estado = 'aceptado' then left(p_cdr, 2048) end,
    proveedor = p_proveedor,
    actualizada = now()
  where id = p_id;
  return true;
end $$;

-- Si un envío quedó a medias (corte de red), administración puede volver a consultarlo.
-- Esta función solo informa qué comprobantes requieren consulta; no cambia estados.
create function public.cpe_por_consultar() returns table (id uuid, venta_id uuid, serie text, numero integer, estado text, actualizada timestamptz)
language sql stable security definer set search_path = '' as $$
  select c.id, c.venta_id, c.serie, c.numero, c.estado, c.actualizada
  from public.cpe_ventas_erp c
  where privado.rol_sistema() = 'admin' and c.estado in ('enviando', 'pendiente', 'incierto')
  order by c.actualizada;
$$;

revoke all on function public.registrar_respuesta_cpe(uuid, text, text, text, text, text, text, text, text),
  public.cpe_por_consultar()
  from public, anon, authenticated, service_role;
grant execute on function public.registrar_respuesta_cpe(uuid, text, text, text, text, text, text, text, text) to service_role;
grant execute on function public.cpe_por_consultar() to authenticated;

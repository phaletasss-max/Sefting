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

-- PT-20: lectura agrupada del estado de archivo para evitar una RPC por firma.
-- Devuelve solo metadatos; los bytes del PDF siguen disponibles únicamente por firma.
create function public.archivos_versiones_firma_acta_erp(p_visita uuid,p_tipo text)
returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor','caja') then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 if p_tipo is null or p_tipo not in ('ingreso','salida') then
  raise exception 'Tipo de acta inválido' using errcode='22023';
 end if;
 return coalesce((
  select jsonb_agg(jsonb_build_object(
   'firma',v.firma_id,
   'sha256',a.sha256,
   'registrada',a.registrada,
   'bytes',case when a.firma_id is null then null else octet_length(a.pdf) end,
   'anulada',f.anulada
  ) order by v.registrada desc,v.firma_id)
  from (
   select * from privado.versiones_firma_acta
   where visita_id=p_visita and tipo=p_tipo
   order by registrada desc,firma_id limit 50
  ) v
  join public.firmas_acta f on f.id=v.firma_id
  left join privado.archivos_version_firma_acta a on a.firma_id=v.firma_id
 ),'[]'::jsonb);
end $$;
revoke all on function public.archivos_versiones_firma_acta_erp(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.archivos_versiones_firma_acta_erp(uuid,text) to authenticated;

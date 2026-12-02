create function public.consultar_existencias_sistema(termino text, pagina integer)
returns table(nombre text, categoria text, marca text, unidad text, existencia numeric)
language sql stable security definer set search_path = '' as $$
  select p.nombre, p.categoria, p.marca, p.unidad,
    coalesce((select sum(e.fisico) from public.existencias e where e.producto_legacy_id=p.legacy_id),0)
  from public.productos p
  where privado.rol_sistema() in ('admin','vendedor','caja')
    and p.tipo='almacenable' and length(trim(p.nombre))>0
    and coalesce(length(termino),0)<=80
    and (
      coalesce(trim(termino),'')='' or
      strpos(lower(p.nombre),lower(trim(termino)))>0 or
      strpos(lower(p.marca),lower(trim(termino)))>0
    )
  order by p.nombre, p.legacy_id
  limit 26 offset ((greatest(1,least(coalesce(pagina,1),1000))-1)*25)
$$;
revoke all on function public.consultar_existencias_sistema(text,integer) from public,anon;
grant execute on function public.consultar_existencias_sistema(text,integer) to authenticated;

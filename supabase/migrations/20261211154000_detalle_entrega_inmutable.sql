-- PT-20 ampliación: congelar exclusivamente el detalle comercial al registrar salida.
-- No reconstruye actas anteriores ni congela aún firmas, fotos, logo o datos maestros.
create table privado.detalles_entrega_acta (
 id uuid primary key references public.actas(id),
 visita_id uuid not null unique references public.visitas(id),
 venta_id uuid references public.ventas_taller(id),
 numero_venta bigint,
 comprobante text,
 registrada timestamptz not null,
 lineas jsonb not null check(jsonb_typeof(lineas)='array'),
 check((venta_id is null)=(numero_venta is null)),
 check(venta_id is not null or lineas='[]'::jsonb)
);
alter table privado.detalles_entrega_acta enable row level security;
revoke all on privado.detalles_entrega_acta from public,anon,authenticated,service_role;
create function privado.impedir_editar_detalle_entrega() returns trigger
language plpgsql set search_path='' as $$
begin
 raise exception 'El detalle original de entrega es inmutable' using errcode='22023';
end $$;
revoke all on function privado.impedir_editar_detalle_entrega() from public,anon,authenticated,service_role;
create trigger impedir_editar_detalle_entrega before update or delete on privado.detalles_entrega_acta
 for each row execute function privado.impedir_editar_detalle_entrega();
create function privado.guardar_detalle_entrega_acta() returns trigger
language plpgsql security definer set search_path='' as $$
declare v public.ventas_taller; c text; l jsonb;
begin
 if new.tipo<>'salida' then return new; end if;
 perform 1 from public.visitas where id=new.visita_id for no key update;
 select * into v from public.ventas_taller where visita_id=new.visita_id and anulada is null for share;
 if found then
   select coalesce(jsonb_agg(jsonb_build_object('tipo',i.tipo,'descripcion',i.descripcion,'cantidad',i.cantidad)
      order by i.orden,i.id),'[]'::jsonb) into l
   from public.ventas_taller_items i where i.venta_id=v.id;
   select x.serie||'-'||x.numero||' ('||x.estado||', '||x.ambiente||')' into c
   from public.cpe_ventas_erp x where x.venta_id=v.id;
 else l:='[]'::jsonb; end if;
 insert into privado.detalles_entrega_acta(id,visita_id,venta_id,numero_venta,comprobante,registrada,lineas)
 values(new.id,new.visita_id,v.id,v.numero,c,new.registrada,l);
 return new;
end $$;
revoke all on function privado.guardar_detalle_entrega_acta() from public,anon,authenticated,service_role;
create trigger guardar_detalle_entrega_acta after insert on public.actas
 for each row execute function privado.guardar_detalle_entrega_acta();

create function public.detalle_entrega_acta_erp(p_visita uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or coalesce(privado.rol_sistema(),'') not in ('admin','vendedor','caja') then
  raise exception 'Acceso denegado' using errcode='42501';
 end if;
 return (select jsonb_build_object('acta',d.id,'visita',d.visita_id,'venta',d.venta_id,
  'numero',d.numero_venta,'comprobante',d.comprobante,'registrada',d.registrada,'lineas',d.lineas)
  from privado.detalles_entrega_acta d where d.visita_id=p_visita);
end $$;
revoke all on function public.detalle_entrega_acta_erp(uuid) from public,anon,authenticated,service_role;
grant execute on function public.detalle_entrega_acta_erp(uuid) to authenticated;

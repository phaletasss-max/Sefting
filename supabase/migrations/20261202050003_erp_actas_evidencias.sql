alter table public.ordenes_trabajo add unique(id,visita_id);
alter table public.actas add column orden_id uuid;
alter table public.actas add foreign key(orden_id,visita_id) references public.ordenes_trabajo(id,visita_id);
alter table public.actas add column correlativo text unique;
alter table public.actas add column checklist jsonb not null default '{}'::jsonb check(jsonb_typeof(checklist)='object');
alter table public.actas add column condicion text not null default '';
alter table public.actas add column firmante text;
alter table public.actas add column conformidad boolean not null default false;
alter table public.actas add column cerrada_en timestamptz;
alter table public.actas add column cerrada_por uuid references public.perfiles(id);
update public.actas set correlativo='LEG-ACT-'||upper(replace(id::text,'-',''));
update public.actas a set orden_id=o.id from public.ordenes_trabajo o where o.visita_id=a.visita_id;
create function privado.preparar_acta_erp() returns trigger language plpgsql security definer set search_path='' as $$
begin
 new.correlativo:=privado.siguiente_correlativo('acta');
 select id into new.orden_id from public.ordenes_trabajo where visita_id=new.visita_id;
 return new;
end $$;
create trigger preparar_acta_erp before insert on public.actas for each row execute function privado.preparar_acta_erp();
create function privado.vincular_acta_orden() returns trigger language plpgsql security definer set search_path='' as $$
begin update public.actas set orden_id=new.id where visita_id=new.visita_id and orden_id is null; return new; end $$;
create trigger vincular_acta_orden after insert on public.ordenes_trabajo for each row execute function privado.vincular_acta_orden();
create function privado.proteger_acta_erp() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' then raise exception 'El acta no se elimina'; end if;
 if old.cerrada_en is not null and not (pg_trigger_depth()>1 and old.orden_id is null and new.orden_id is not null and to_jsonb(new)-'orden_id'=to_jsonb(old)-'orden_id')
 then raise exception 'Acta cerrada inmutable'; end if;
 return new;
end $$;
create trigger proteger_acta_erp before update or delete on public.actas for each row execute function privado.proteger_acta_erp();

create table public.acta_evidencias (
 id uuid primary key default gen_random_uuid(), acta_id uuid not null references public.actas(id),
 clase text not null check(clase in ('foto','firma')), objeto text not null unique,
 mime text not null check(mime in ('image/jpeg','image/png','image/webp')),
 bytes integer not null check(bytes between 1 and 3145728),
 estado text not null default 'pendiente' check(estado in ('pendiente','lista','fallida')),
 actor_id uuid not null references public.perfiles(id), fecha timestamptz not null default now()
);
alter table public.acta_evidencias enable row level security;
revoke all on public.acta_evidencias from public,anon,authenticated,service_role;
grant select on public.acta_evidencias to authenticated;
create function privado.mecanico_acta_asignada(documento uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(privado.rol_sistema()='mecanico' and exists(
 select 1 from public.actas a join public.ordenes_trabajo o on o.id=a.orden_id
 where a.id=documento and o.operador_id=auth.uid()),false)
$$;
revoke all on function privado.mecanico_acta_asignada(uuid) from public,anon,authenticated;
grant execute on function privado.mecanico_acta_asignada(uuid) to authenticated;
create policy acta_evidencias_lectura on public.acta_evidencias for select to authenticated using (
 (select privado.rol_sistema()) in ('admin','vendedor','caja') or
 (estado='lista' and privado.mecanico_acta_asignada(acta_id))
);
create trigger auditoria_acta_evidencias after insert or update on public.acta_evidencias for each row execute function privado.registrar_auditoria();

create function public.guardar_acta_erp(documento uuid,p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare clave text;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 if coalesce(length(trim(p->>'condicion')),0) not between 2 and 2000 or coalesce(length(trim(p->>'firmante')),0) not between 2 and 120
 or jsonb_typeof(p->'checklist') is distinct from 'object' then raise exception 'Acta inválida'; end if;
 foreach clave in array array['carroceria','interior','accesorios','documentacion'] loop
  if coalesce(p->'checklist'->>clave,'') not in ('conforme','observado','no_aplica') then raise exception 'Checklist inválido'; end if;
 end loop;
 if exists(select 1 from jsonb_object_keys(p->'checklist') k where k not in ('carroceria','interior','accesorios','documentacion')) then raise exception 'Checklist inválido'; end if;
 update public.actas set checklist=p->'checklist',condicion=trim(p->>'condicion'),firmante=trim(p->>'firmante'),conformidad=coalesce((p->>'conformidad')::boolean,false)
 where id=documento and cerrada_en is null;
 if not found then raise exception 'Acta no editable'; end if;
end $$;
create function public.reservar_evidencia_acta(documento uuid,p_clase text,p_mime text,p_bytes integer) returns text
language plpgsql security definer set search_path='' as $$
declare a public.actas; ruta text; ext text;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 select * into strict a from public.actas where id=documento and cerrada_en is null for update;
 ext:=case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' end;
 if ext is null or p_bytes is null or p_bytes not between 1 and 3145728 or coalesce(p_clase,'') not in ('foto','firma') then raise exception 'Archivo inválido'; end if;
 if (select count(*) from public.acta_evidencias where acta_id=documento and estado<>'fallida')>=30 then raise exception 'Máximo de evidencias alcanzado'; end if;
 ruta:=documento::text||'/'||gen_random_uuid()::text||'.'||ext;
 insert into public.acta_evidencias(acta_id,clase,objeto,mime,bytes,actor_id) values(documento,p_clase,ruta,p_mime,p_bytes,auth.uid());
 return ruta;
end $$;
create function public.confirmar_evidencia_acta(ruta text,exito boolean) returns void
language plpgsql security definer set search_path='' as $$
declare e public.acta_evidencias;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 select * into strict e from public.acta_evidencias where objeto=ruta and actor_id=auth.uid() and estado='pendiente';
 perform 1 from public.actas where id=e.acta_id and cerrada_en is null for update;
 if not found then raise exception 'Acta cerrada'; end if;
 if exito and not exists(select 1 from storage.objects o where o.bucket_id='actas-privadas' and o.name=ruta
 and o.metadata->>'mimetype'=e.mime and (o.metadata->>'size')::numeric=e.bytes)
 then raise exception 'Archivo no verificado'; end if;
 update public.acta_evidencias set estado=case when exito then 'lista' else 'fallida' end where id=e.id and estado='pendiente';
 if not found then raise exception 'Evidencia no disponible'; end if;
end $$;
create function public.cerrar_acta_erp(documento uuid) returns void
language plpgsql security definer set search_path='' as $$
declare a public.actas;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 select * into strict a from public.actas where id=documento and cerrada_en is null for update;
 if a.firmante is null or length(a.condicion)<2 or not a.conformidad or not(a.checklist ?& array['carroceria','interior','accesorios','documentacion'])
 or not exists(select 1 from public.acta_evidencias where acta_id=documento and clase='firma' and estado='lista')
 or not exists(select 1 from public.acta_evidencias where acta_id=documento and clase='foto' and estado='lista')
 or exists(select 1 from public.acta_evidencias where acta_id=documento and estado='pendiente')
 then raise exception 'Acta incompleta: checklist, conformidad, foto y firma requeridos'; end if;
 update public.actas set cerrada_en=now(),cerrada_por=auth.uid() where id=documento;
end $$;
create function public.puede_leer_evidencia_acta(ruta text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.acta_evidencias where objeto=ruta and estado='lista' and (privado.rol_sistema() in ('admin','vendedor','caja') or privado.mecanico_acta_asignada(acta_id)))
$$;
create function public.puede_subir_evidencia_acta(ruta text) returns boolean
language sql stable security definer set search_path='' as $$
 select privado.rol_sistema() in ('admin','vendedor') and exists(select 1 from public.acta_evidencias e join public.actas a on a.id=e.acta_id
 where e.objeto=ruta and e.actor_id=auth.uid() and e.estado='pendiente' and a.cerrada_en is null)
$$;
revoke all on function public.guardar_acta_erp(uuid,jsonb),public.reservar_evidencia_acta(uuid,text,text,integer),public.confirmar_evidencia_acta(text,boolean),public.cerrar_acta_erp(uuid),public.puede_leer_evidencia_acta(text),public.puede_subir_evidencia_acta(text) from public,anon;
grant execute on function public.guardar_acta_erp(uuid,jsonb),public.reservar_evidencia_acta(uuid,text,text,integer),public.confirmar_evidencia_acta(text,boolean),public.cerrar_acta_erp(uuid),public.puede_leer_evidencia_acta(text),public.puede_subir_evidencia_acta(text) to authenticated;
revoke all on function privado.preparar_acta_erp(),privado.vincular_acta_orden(),privado.proteger_acta_erp() from public,anon,authenticated;
-- PGlite fixtures do not have Storage; actual Supabase must validate these policies.
do $$ begin
 if to_regclass('storage.buckets') is not null and to_regclass('storage.objects') is not null then
  insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
  values('actas-privadas','actas-privadas',false,3145728,array['image/jpeg','image/png','image/webp'])
  on conflict(id) do update set public=false,file_size_limit=3145728,allowed_mime_types=excluded.allowed_mime_types;
  execute 'create policy sefting_actas_select on storage.objects for select to authenticated using (bucket_id=''actas-privadas'' and public.puede_leer_evidencia_acta(name))';
  execute 'create policy sefting_actas_insert on storage.objects for insert to authenticated with check (bucket_id=''actas-privadas'' and public.puede_subir_evidencia_acta(name))';
 end if;
end $$;

-- Creating an order assigns it; starting work is a separate operation.
create function public.iniciar_orden_erp(documento uuid) returns void
language plpgsql security definer set search_path='' as $orden$
declare o public.ordenes_trabajo; v public.visitas; r text;
begin
 r:=coalesce(privado.rol_sistema(),'');
 if r not in ('admin','vendedor','mecanico') then raise exception 'Operación no autorizada'; end if;
 select * into strict v from public.visitas where id=(select visita_id from public.ordenes_trabajo where id=documento) for update;
 select * into strict o from public.ordenes_trabajo where id=documento for update;
 if r='mecanico' and o.operador_id is distinct from auth.uid() then raise exception 'Operación no autorizada'; end if;
 if o.cancelada_en is not null or o.finalizada is not null then raise exception 'Orden no disponible'; end if;
 if o.iniciada_en is not null and v.estado='en_proceso' then return; end if;
 if v.estado<>'asignado' then raise exception 'Orden no disponible'; end if;
 if (select exigir_acta_ingreso_cerrada from public.configuracion_erp where clave='principal') and not exists(select 1 from public.actas where visita_id=v.id and tipo='ingreso' and cerrada_en is not null) then raise exception 'Cierra el acta de ingreso antes de iniciar el trabajo'; end if;
 update public.ordenes_trabajo set iniciada_en=now() where id=o.id;
 update public.visitas set estado='en_proceso' where id=v.id;
end $orden$;
create function public.cancelar_orden_erp(documento uuid,motivo text) returns void
language plpgsql security definer set search_path='' as $orden$
declare o public.ordenes_trabajo; v public.visitas;
begin
 if coalesce(privado.rol_sistema(),'')<>'admin' or coalesce(length(trim(motivo)),0) not between 2 and 500 then raise exception 'Autorización y motivo requeridos'; end if;
 select * into strict v from public.visitas where id=(select visita_id from public.ordenes_trabajo where id=documento) for update;
 select * into strict o from public.ordenes_trabajo where id=documento for update;
 if exists(select 1 from public.movimientos_kardex where orden_id=o.id) then raise exception 'No se puede cancelar: la orden tiene movimientos de stock. Requiere conciliación manual.'; end if;
 if o.cancelada_en is not null then return; end if;
 if v.estado not in ('asignado','en_proceso','listo') then raise exception 'Orden no cancelable'; end if;
 update public.ordenes_trabajo set cancelada_en=now(),motivo_cancelacion=trim(motivo) where id=o.id;
 update public.visitas set estado='cancelado',salida=now() where id=v.id;
end $orden$;
create function privado.validar_kardex_orden() returns trigger language plpgsql set search_path='' as $orden$
declare cancelada timestamptz;
begin
 if new.orden_id is not null then
 select cancelada_en into strict cancelada from public.ordenes_trabajo where id=new.orden_id for update;
 if cancelada is not null then raise exception 'Orden cancelada: no admite movimientos'; end if;
 end if;
 return new;
end $orden$;
create trigger validar_kardex_orden before insert on public.movimientos_kardex for each row execute function privado.validar_kardex_orden();
revoke all on function privado.validar_kardex_orden(),public.iniciar_orden_erp(uuid),public.cancelar_orden_erp(uuid,text) from public,anon,authenticated;
grant execute on function public.iniciar_orden_erp(uuid),public.cancelar_orden_erp(uuid,text) to authenticated;
create function public.evidencias_orden_erp(documento uuid) returns table(id uuid,clase text,objeto text,fecha timestamptz)
language sql stable security definer set search_path='' as $orden$
 select e.id,e.clase,e.objeto,e.fecha from public.acta_evidencias e join public.actas a on a.id=e.acta_id
 where a.orden_id=documento and e.estado='lista' and (privado.rol_sistema() in ('admin','vendedor','caja') or privado.mecanico_acta_asignada(a.id))
 order by e.fecha,e.id
$orden$;
revoke all on function public.evidencias_orden_erp(uuid) from public,anon;
grant execute on function public.evidencias_orden_erp(uuid) to authenticated;

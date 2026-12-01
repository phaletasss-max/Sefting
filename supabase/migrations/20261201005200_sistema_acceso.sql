create table public.sedes (
 id uuid primary key default gen_random_uuid(),
 legacy_id text unique,
 nombre text not null,
 activo boolean not null default true
);
create table public.perfiles (
 id uuid primary key references auth.users(id),
 nombre text not null check (length(nombre) between 2 and 120),
 rol text not null check (rol in ('admin','vendedor','mecanico','caja')),
 sede_id uuid references public.sedes(id),
 activo boolean not null default true,
 max_descuento numeric(5,2) not null default 0 check (max_descuento between 0 and 100),
 debe_cambiar_password boolean not null default true
);
create table public.auditoria (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid,
 tabla text not null,
 registro_id uuid not null,
 operacion text not null,
 antes jsonb,
 despues jsonb,
 fecha timestamptz not null default now()
);

alter table public.sedes enable row level security;
alter table public.perfiles enable row level security;
alter table public.auditoria enable row level security;
revoke all on public.sedes, public.perfiles, public.auditoria from public, anon, authenticated, service_role;
grant select on public.sedes, public.perfiles, public.auditoria to authenticated;
grant insert (id,nombre,rol,sede_id,activo,max_descuento), update (nombre,rol,sede_id,activo,max_descuento) on public.perfiles to authenticated;
grant select,insert,update on public.sedes,public.perfiles to service_role;
grant select on public.auditoria to service_role;

create schema if not exists privado;
revoke all on schema privado from public, anon, authenticated;
grant usage on schema privado to authenticated;
create function privado.rol_sistema() returns text
language sql stable security definer set search_path = '' as $$
 select p.rol from public.perfiles p where p.id=auth.uid() and p.activo and not p.debe_cambiar_password
 and (p.rol <> 'admin' or auth.jwt()->>'aal'='aal2')
$$;
revoke all on function privado.rol_sistema() from public, anon;
grant execute on function privado.rol_sistema() to authenticated;

create policy perfiles_lectura on public.perfiles for select to authenticated
using (id=auth.uid() or (select privado.rol_sistema())='admin');
create policy perfiles_creacion on public.perfiles for insert to authenticated
with check ((select privado.rol_sistema())='admin' and id<>auth.uid());
create policy perfiles_edicion on public.perfiles for update to authenticated
using ((select privado.rol_sistema())='admin' and id<>auth.uid())
with check ((select privado.rol_sistema())='admin' and id<>auth.uid());
create policy sedes_lectura on public.sedes for select to authenticated using ((select privado.rol_sistema()) is not null);
create policy auditoria_lectura on public.auditoria for select to authenticated using ((select privado.rol_sistema())='admin');

create function privado.registrar_auditoria() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 insert into public.auditoria(actor_id,tabla,registro_id,operacion,antes,despues)
 values(auth.uid(),tg_table_name,coalesce(new.id, old.id),tg_op,
 case when tg_op<>'INSERT' then to_jsonb(old) end,
 case when tg_op<>'DELETE' then to_jsonb(new) end);
 return coalesce(new,old);
end;
$$;
revoke all on function privado.registrar_auditoria() from public,anon,authenticated;
create trigger auditoria_perfiles after insert or update or delete on public.perfiles
for each row execute function privado.registrar_auditoria();
create trigger auditoria_sedes after insert or update or delete on public.sedes
for each row execute function privado.registrar_auditoria();

create function privado.password_actualizado() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 update public.perfiles set debe_cambiar_password=false
 where id=new.id and debe_cambiar_password;
 return new;
end;
$$;
revoke all on function privado.password_actualizado() from public,anon,authenticated;
create trigger perfil_password_actualizado after update of encrypted_password on auth.users
for each row when (old.encrypted_password is distinct from new.encrypted_password)
execute function privado.password_actualizado();

create function public.buscar_productos_sistema(termino text)
returns table(slug text,nombre text,categoria text,marca text)
language sql stable security definer set search_path = '' as $$
 select p.slug,p.nombre,p.categoria,p.marca from public.productos p
 where privado.rol_sistema() in ('admin','caja','vendedor') and length(trim(termino)) between 2 and 80
 and p.activo and (strpos(lower(p.nombre),lower(trim(termino)))>0 or strpos(lower(p.marca),lower(trim(termino)))>0)
 order by p.nombre,p.legacy_id limit 30
$$;
revoke all on function public.buscar_productos_sistema(text) from public,anon;
grant execute on function public.buscar_productos_sistema(text) to authenticated;

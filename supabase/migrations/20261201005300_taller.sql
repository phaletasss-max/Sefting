create table public.clientes (
 id uuid primary key default gen_random_uuid(), legacy_id text unique,
 nombre text not null check(length(nombre) between 2 and 120), documento text unique,
 telefono text, activo boolean not null default true
);
create table public.vehiculos (
 id uuid primary key default gen_random_uuid(), legacy_id text unique, cliente_id uuid not null references public.clientes(id),
 placa text unique not null check(placa ~ '^[A-Z0-9]{5,10}$'), marca text not null, modelo text not null,
 anio integer check(anio between 1900 and 2100), color text, vin text, kilometraje integer not null check(kilometraje>=0),
 unique(id,cliente_id)
);
create table public.visitas (
 id uuid primary key default gen_random_uuid(), legacy_id text unique,
 vehiculo_id uuid not null, cliente_id uuid not null, estado text not null default 'ingresado'
 check(estado in ('ingresado','cotizado','aprobado','en_proceso','listo','entregado')),
 ingreso timestamptz not null default now(), salida timestamptz, kilometraje integer not null check(kilometraje>=0),
 combustible text, observaciones text not null default '', operador_id uuid references public.perfiles(id),
 foreign key(vehiculo_id,cliente_id) references public.vehiculos(id,cliente_id),
 unique(id,vehiculo_id,cliente_id)
);
create unique index visitas_una_abierta on public.visitas(vehiculo_id) where salida is null;
create table public.actas (
 id uuid primary key default gen_random_uuid(), legacy_id text unique, visita_id uuid not null,
 vehiculo_id uuid not null, cliente_id uuid not null, tipo text not null check(tipo in ('ingreso','salida')),
 registrada timestamptz not null default now(), kilometraje integer not null,
 combustible text, observaciones text not null,
 foreign key(visita_id,vehiculo_id,cliente_id) references public.visitas(id,vehiculo_id,cliente_id),
 unique(visita_id,tipo)
);
create table public.cotizaciones (
 id uuid primary key default gen_random_uuid(), legacy_id text unique, visita_id uuid not null unique,
 vehiculo_id uuid not null, cliente_id uuid not null, creada timestamptz not null default now(),
 descripcion text not null, subtotal numeric(12,2) not null check(subtotal>=0 and subtotal<=8474576271.17),
 igv numeric(12,2) generated always as (round(subtotal*0.18,2)) stored,
 total numeric(12,2) generated always as (round(subtotal*1.18,2)) stored,
 foreign key(visita_id,vehiculo_id,cliente_id) references public.visitas(id,vehiculo_id,cliente_id)
);
create table public.ordenes_trabajo (
 id uuid primary key default gen_random_uuid(), legacy_id text unique, visita_id uuid not null unique,
 vehiculo_id uuid not null, cliente_id uuid not null, operador_id uuid not null references public.perfiles(id),
 descripcion text not null, placa text not null, creada timestamptz not null default now(), finalizada timestamptz,
 garantia_dias integer not null default 0 check(garantia_dias between 0 and 3650), garantia_hasta date,
 foreign key(visita_id,vehiculo_id,cliente_id) references public.visitas(id,vehiculo_id,cliente_id)
);

do $$
declare nombre text;
begin
 foreach nombre in array array['clientes','vehiculos','visitas','actas','cotizaciones','ordenes_trabajo'] loop
  execute format('alter table public.%I enable row level security',nombre);
  execute format('revoke all on public.%I from public,anon,authenticated,service_role',nombre);
  execute format('grant select on public.%I to authenticated',nombre);
  execute format('create trigger auditoria_%I after insert or update on public.%I for each row execute function privado.registrar_auditoria()',nombre,nombre);
 end loop;
end $$;
create policy clientes_lectura on public.clientes for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create policy vehiculos_lectura on public.vehiculos for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create policy visitas_lectura on public.visitas for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create policy actas_lectura on public.actas for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create policy cotizaciones_lectura on public.cotizaciones for select to authenticated using ((select privado.rol_sistema()) in ('admin','vendedor','caja'));
create policy ordenes_lectura on public.ordenes_trabajo for select to authenticated using (
 (select privado.rol_sistema()) in ('admin','vendedor','caja') or
 ((select privado.rol_sistema())='mecanico' and operador_id=(select auth.uid()))
);
-- The assignment list carries only names and identifiers for active mechanics.
create function public.mecanicos_taller() returns table(id uuid,nombre text)
language sql security definer stable set search_path='' as $$
 select p.id,p.nombre from public.perfiles p where privado.rol_sistema() in ('admin','vendedor') and p.rol='mecanico' and p.activo order by p.nombre
$$;

create function public.registrar_vehiculo(p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare propietario uuid; vehiculo uuid;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 propietario:=nullif(p->>'cliente_id','')::uuid;
 if propietario is null then
  insert into public.clientes(nombre,documento,telefono) values(trim(p->>'nombre'),nullif(trim(p->>'documento'),''),nullif(trim(p->>'telefono'),'')) returning id into propietario;
 elsif not exists(select 1 from public.clientes where id=propietario and activo) then raise exception 'Propietario inválido'; end if;
 if not (length(trim(p->>'marca')) between 1 and 80 and length(trim(p->>'modelo')) between 1 and 80) then raise exception 'Vehículo inválido'; end if;
 insert into public.vehiculos(cliente_id,placa,marca,modelo,kilometraje,anio,color,vin)
 values(propietario,upper(regexp_replace(p->>'placa','[- ]','','g')),trim(p->>'marca'),trim(p->>'modelo'),
 (p->>'kilometraje')::int,nullif(p->>'anio','')::int,nullif(p->>'color',''),nullif(p->>'vin','')) returning id into vehiculo;
 return vehiculo;
end $$;

create function public.ingresar_visita(p jsonb) returns uuid
language plpgsql security definer set search_path='' as $$
declare vehiculo public.vehiculos; visita public.visitas; km integer; observaciones text;
begin
 if coalesce(privado.rol_sistema(),'') not in ('admin','vendedor') then raise exception 'Operación no autorizada'; end if;
 select * into strict vehiculo from public.vehiculos where id=(p->>'vehiculo_id')::uuid for update;
 km:=(p->>'kilometraje')::int;
 observaciones:=left(coalesce(p->>'observaciones',''),2000);
 if km<vehiculo.kilometraje then raise exception 'Kilometraje inferior al registrado'; end if;
 insert into public.visitas(vehiculo_id,cliente_id,kilometraje,combustible,observaciones)
 values(vehiculo.id,vehiculo.cliente_id,km,left(p->>'combustible',30),observaciones) returning * into visita;
 insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,combustible,observaciones)
 values(visita.id,vehiculo.id,vehiculo.cliente_id,'ingreso',km,visita.combustible,observaciones);
 update public.vehiculos set kilometraje=km where id=vehiculo.id;
 return visita.id;
end $$;

create function public.avanzar_visita(p jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare visita public.visitas; rol text; siguiente text; km integer; asignado uuid; garantia integer;
begin
 rol:=coalesce(privado.rol_sistema(),'');
 if rol not in ('admin','vendedor','mecanico') then raise exception 'Operación no autorizada'; end if;
 select * into strict visita from public.visitas where id=(p->>'id')::uuid for update;
 siguiente:=p->>'estado';
 if rol='mecanico' and (visita.operador_id is distinct from auth.uid() or siguiente is distinct from 'listo') then raise exception 'Operación no autorizada'; end if;
 if siguiente='cotizado' and visita.estado='ingresado' and rol in ('admin','vendedor') then
  if not (length(trim(p->>'descripcion')) between 2 and 1000) then raise exception 'Descripción inválida'; end if;
  insert into public.cotizaciones(visita_id,vehiculo_id,cliente_id,descripcion,subtotal)
  values(visita.id,visita.vehiculo_id,visita.cliente_id,trim(p->>'descripcion'),(p->>'subtotal')::numeric);
 elsif siguiente='aprobado' and visita.estado='cotizado' and rol in ('admin','vendedor') then
  null;
 elsif siguiente='en_proceso' and visita.estado='aprobado' and rol in ('admin','vendedor') then
  if coalesce(length(trim(p->>'instrucciones')),0) not between 2 and 1000 then raise exception 'Instrucciones inválidas'; end if;
  asignado:=(p->>'operador_id')::uuid;
  garantia:=coalesce((p->>'garantia_dias')::int,0);
  if not exists(select 1 from public.perfiles p_mech where p_mech.id=asignado and p_mech.activo and p_mech.rol='mecanico') then raise exception 'Operador inválido'; end if;
  insert into public.ordenes_trabajo(visita_id,vehiculo_id,cliente_id,operador_id,descripcion,placa,garantia_dias)
  select visita.id,visita.vehiculo_id,visita.cliente_id,asignado,trim(p->>'instrucciones'),v.placa,garantia
  from public.cotizaciones c join public.vehiculos v on v.id=visita.vehiculo_id where c.visita_id=visita.id;
  update public.visitas set operador_id=asignado where id=visita.id;
 elsif siguiente='listo' and visita.estado='en_proceso' then
  update public.ordenes_trabajo set finalizada=now() where visita_id=visita.id;
 elsif siguiente='entregado' and visita.estado='listo' and rol in ('admin','vendedor') then
  km:=(p->>'kilometraje')::int;
  if km is null or km<visita.kilometraje then raise exception 'Kilometraje inválido'; end if;
  insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,observaciones)
  values(visita.id,visita.vehiculo_id,visita.cliente_id,'salida',km,left(coalesce(p->>'observaciones',''),2000));
  update public.vehiculos set kilometraje=km where id=visita.vehiculo_id;
  update public.ordenes_trabajo set garantia_hasta=(now() at time zone 'America/Lima')::date+garantia_dias
  where visita_id=visita.id and garantia_dias>0;
  update public.visitas set salida=now() where id=visita.id;
 else raise exception 'Transición inválida'; end if;
 update public.visitas set estado=siguiente where id=visita.id;
end $$;

revoke all on function public.registrar_vehiculo(jsonb),public.ingresar_visita(jsonb),public.avanzar_visita(jsonb),public.mecanicos_taller() from public,anon;
grant execute on function public.registrar_vehiculo(jsonb),public.ingresar_visita(jsonb),public.avanzar_visita(jsonb),public.mecanicos_taller() to authenticated;

create function public.buscar_vehiculos_sistema(termino text)
returns table(id uuid,placa text,propietario text)
language sql stable security invoker set search_path='' as $$
 select v.id,v.placa,c.nombre from public.vehiculos v join public.clientes c on c.id=v.cliente_id
 where length(trim(termino)) between 2 and 80 and (
 strpos(v.placa,upper(regexp_replace(trim(termino),'[- ]','','g')))>0 and regexp_replace(trim(termino),'[- ]','','g')<>''
 or strpos(lower(c.nombre),lower(trim(termino)))>0 or c.documento=trim(termino))
 order by v.placa limit 30
$$;
revoke all on function public.buscar_vehiculos_sistema(text) from public,anon;
grant execute on function public.buscar_vehiculos_sistema(text) to authenticated;

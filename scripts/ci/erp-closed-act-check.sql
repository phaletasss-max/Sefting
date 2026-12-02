do $ci$
declare doc uuid;
begin
 select id into strict doc from public.actas where cerrada_en is not null limit 1;
 begin
 update public.actas set condicion='Cambio directo no autorizado' where id=doc;
 raise exception 'Acta cerrada editable';
 exception when raise_exception then
 if sqlerrm not like '%Acta cerrada inmutable%' then raise; end if;
 end;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='productos' and column_name='costo') then raise exception 'Columna antigua presente'; end if;
 raise notice 'PASS PostgreSQL real: acta cerrada inmutable y productos sin costo';
end $ci$;

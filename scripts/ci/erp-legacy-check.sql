do $ci$
declare c record; n bigint;
begin
 for c in select * from ci_erp.conteos loop
 execute format('select count(*) from public.%I',c.tabla) into n;
 if n<>c.n then raise exception 'Conteo cambiado: %',c.tabla; end if;
 end loop;
 if exists(select 1 from ci_erp.costos c left join public.productos p on p.legacy_id=c.legacy_id left join public.producto_costos pc on pc.id=p.id where c.costo is distinct from pc.costo) then raise exception 'Costos cambiados'; end if;
 if exists(select 1 from ci_erp.stock s left join public.existencias e on e.legacy_id=s.legacy_id where s.fisico is distinct from e.fisico) then raise exception 'Stock cambiado'; end if;
 if (select count(*) from public.movimientos_kardex where tipo='apertura')<>(select count(*) from ci_erp.stock) then raise exception 'Apertura inconsistente'; end if;
 if not exists(select 1 from public.cotizaciones where heredada and tasa_igv=18 and total=118) then raise exception 'Cotización histórica alterada'; end if;
 if exists(select 1 from information_schema.columns where table_schema='public' and table_name='productos' and column_name='costo') then raise exception 'Columna antigua presente'; end if;
 raise notice 'PASS PostgreSQL real: conteos, costos, stock, apertura e histórico';
end $ci$;

do $check$
declare t record; n bigint;
begin
 for t in select * from ci_erp.conteos loop
  execute format('select count(*) from public.%I',t.tabla) into n;
  if n<>t.n then raise exception 'Conteo tras rollback distinto: %',t.tabla; end if;
 end loop;
 if not exists(select 1 from public.cotizaciones where subtotal=100 and igv=18 and total=118) then raise exception 'Rollback cambió documento histórico'; end if;
 if exists(select 1 from ci_erp.costos c left join public.productos p on p.legacy_id=c.legacy_id where c.costo is distinct from p.costo) then raise exception 'Rollback cambió costos'; end if;
 if exists(select 1 from ci_erp.stock s left join public.existencias e on e.legacy_id=s.legacy_id where s.fisico is distinct from e.fisico) then raise exception 'Rollback cambió stock'; end if;
end $check$;

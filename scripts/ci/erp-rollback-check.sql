do $ci$
begin
 if exists(select 1 from ci_erp.costos c left join public.productos p on p.legacy_id=c.legacy_id where c.costo is distinct from p.costo) then raise exception 'Reversión perdió costos'; end if;
 if exists(select 1 from ci_erp.stock s left join public.existencias e on e.legacy_id=s.legacy_id where s.fisico is distinct from e.fisico) then raise exception 'Reversión perdió stock'; end if;
 raise notice 'PASS PostgreSQL real: reversión de migración 2 conserva costos y stock';
end $ci$;

-- PT-21.4 (corrección) · Orden estable de la línea de tiempo.
-- Los hechos de una misma transacción comparten la hora (now()), y desempatar por el id aleatorio
-- los mostraba en cualquier orden (por ejemplo, el acta antes de la apertura). La secuencia guarda
-- el orden real de registro.
-- Agregar la columna no dispara los triggers de fila, así que la bitácora sigue intacta.

alter table public.ot_eventos add column secuencia bigint generated always as identity;
create index ot_eventos_orden_secuencia on public.ot_eventos (orden_id, secuencia);

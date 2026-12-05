-- PT-18.5 · Datos de ejemplo para un proyecto Supabase de PRUEBAS. NUNCA en producción.
--
-- Carga datos ficticios para practicar con el manual (docs/manual/): clientes, vehículos,
-- repuestos con existencias y servicios. Los usuarios se crean aparte con
-- `npm run admin:crear` (y desde Seguridad para el resto de roles).
--
-- Cómo usarlo, en el SQL Editor del proyecto de pruebas, con todas las migraciones aplicadas:
--   1. Ejecuta primero:  select set_config('sefting.datos_ejemplo', 'si', false);
--   2. Ejecuta este archivo completo en la misma sesión.
--
-- Protecciones: se niega a correr sin el paso 1 o si la base ya tiene clientes o repuestos
-- que no son de ejemplo (como la de producción, que tiene los datos importados). Se puede
-- ejecutar dos veces: lo que ya existe no se duplica. Todos los nombres, documentos y placas
-- son inventados; los códigos empiezan con EJEMPLO- para reconocerlos.

do $$
begin
  if coalesce(current_setting('sefting.datos_ejemplo', true), '') <> 'si' then
    raise exception 'Primero ejecuta: select set_config(''sefting.datos_ejemplo'', ''si'', false);'
      using errcode = '22023';
  end if;
  if exists (select 1 from public.clientes where coalesce(legacy_id, '') not like 'EJEMPLO-%')
    or exists (select 1 from public.productos where legacy_id not like 'EJEMPLO-%') then
    raise exception 'Esta base ya tiene datos reales: los datos de ejemplo son solo para un proyecto de pruebas vacío'
      using errcode = '22023';
  end if;
end $$;

insert into public.clientes (legacy_id, nombre, documento, telefono) values
  ('EJEMPLO-C1', 'Rosa Quispe Huamán (ejemplo)', '40000001', '900000001'),
  ('EJEMPLO-C2', 'Transportes Ejemplo S.A.C.', '20000000001', '900000002'),
  ('EJEMPLO-C3', 'Luis Pérez Ccanto (ejemplo)', '40000003', '900000003')
on conflict (legacy_id) do nothing;

insert into public.vehiculos (legacy_id, cliente_id, placa, marca, modelo, anio, color, kilometraje)
select v.legacy_id, c.id, v.placa, v.marca, v.modelo, v.anio, v.color, v.km
from (values
  ('EJEMPLO-V1', 'EJEMPLO-C1', 'EJM001', 'Toyota', 'Yaris', 2018, 'Blanco', 85000),
  ('EJEMPLO-V2', 'EJEMPLO-C2', 'EJM002', 'Hyundai', 'H-1', 2016, 'Plata', 210000),
  ('EJEMPLO-V3', 'EJEMPLO-C2', 'EJM003', 'Nissan', 'Frontier', 2020, 'Gris', 64000),
  ('EJEMPLO-V4', 'EJEMPLO-C3', 'EJM004', 'Kia', 'Rio', 2019, 'Rojo', 47000)
) as v(legacy_id, cliente, placa, marca, modelo, anio, color, km)
join public.clientes c on c.legacy_id = v.cliente
on conflict (legacy_id) do nothing;

insert into public.productos (legacy_id, nombre, categoria, marca, descripcion, unidad, tipo, activo, costo, precio_minorista) values
  ('EJEMPLO-P1', 'Aceite de motor 10W-30 (galón)', 'Lubricantes', 'Marca Ejemplo', 'Galón de 4 L', 'GLN', 'almacenable', true, 65, 95),
  ('EJEMPLO-P2', 'Filtro de aceite', 'Filtros', 'Marca Ejemplo', 'Para motores 1.3 a 1.6', 'UND', 'almacenable', true, 12, 25),
  ('EJEMPLO-P3', 'Filtro de aire', 'Filtros', 'Marca Ejemplo', 'Panel estándar', 'UND', 'almacenable', true, 18, 35),
  ('EJEMPLO-P4', 'Pastillas de freno delanteras', 'Frenos', 'Marca Ejemplo', 'Juego de 4', 'JGO', 'almacenable', true, 70, 130),
  ('EJEMPLO-P5', 'Bujía de iridio', 'Encendido', 'Marca Ejemplo', 'Unidad', 'UND', 'almacenable', true, 22, 40),
  ('EJEMPLO-S1', 'Cambio de aceite y filtro', 'Servicios', '', 'Mano de obra', 'SERV', 'servicio', true, null, 40),
  ('EJEMPLO-S2', 'Mantenimiento de frenos', 'Servicios', '', 'Mano de obra, ambos ejes', 'SERV', 'servicio', true, null, 120),
  ('EJEMPLO-S3', 'Diagnóstico con escáner', 'Servicios', '', 'Lectura y borrado de códigos', 'SERV', 'servicio', true, null, 60)
on conflict (legacy_id) do nothing;

insert into public.existencias (legacy_id, producto_legacy_id, almacen_legacy_id, fisico) values
  ('EJEMPLO-E1', 'EJEMPLO-P1', 'PRINCIPAL', 20),
  ('EJEMPLO-E2', 'EJEMPLO-P2', 'PRINCIPAL', 15),
  ('EJEMPLO-E3', 'EJEMPLO-P3', 'PRINCIPAL', 8),
  ('EJEMPLO-E4', 'EJEMPLO-P4', 'PRINCIPAL', 4),
  ('EJEMPLO-E5', 'EJEMPLO-P5', 'PRINCIPAL', 2)
on conflict (legacy_id) do nothing;

select 'Datos de ejemplo cargados' as resultado,
  (select count(*) from public.clientes where legacy_id like 'EJEMPLO-%') as clientes,
  (select count(*) from public.vehiculos where legacy_id like 'EJEMPLO-%') as vehiculos,
  (select count(*) from public.productos where legacy_id like 'EJEMPLO-%') as productos;

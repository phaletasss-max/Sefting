-- PT-18.4: vistas con permisos del invocador y RLS explícito en sus tablas fuente.
-- Evita que las vistas públicas hereden los permisos del propietario y expongan filas
-- que el rol autenticado no debería consultar directamente.

-- Las proyecciones públicas de la empresa solo pueden leer la fila de configuración
-- y las columnas destinadas a mostrarse en la web y en los documentos.
grant select (legacy_id, nombre, nombre_comercial, ruc, direccion, ciudad,
  telefono, whatsapp, email, rubro, eslogan) on public.empresa to anon;
create policy empresa_publica_anon_lectura on public.empresa
  for select to anon using (legacy_id = 'config-empresa');

-- El logo vigente es público por diseño; el historial y los metadatos internos no.
grant select (sha256, ancho, alto, contenido, vigente) on public.empresa_logos to anon;
create policy empresa_logo_publico_anon_lectura on public.empresa_logos
  for select to anon using (vigente);

-- La vista del logo se consulta con la clave pública desde los generadores de PDF.
-- Los clientes autenticados no necesitan leerla: la configuración usa empresa_erp().
revoke select on public.empresa_logo_publico from authenticated;

-- Las vistas de devoluciones necesitan consultar tablas privadas. Se otorgan únicamente
-- las columnas que proyectan y se aplican políticas por rol en las tablas fuente.
grant usage on schema privado to authenticated;
grant execute on function privado.rol_sistema() to authenticated;

grant select (id, venta_id, registrada, base_cent, igv_cent, reembolso_cent)
  on privado.devoluciones_parciales_erp to authenticated;
create policy devoluciones_parciales_vistas_lectura on privado.devoluciones_parciales_erp
  for select to authenticated
  using ((select privado.rol_sistema()) = any (array['admin','vendedor','caja']::text[]));

grant select (devolucion_id, movimiento_id, base_cent)
  on privado.devoluciones_parciales_lineas_erp to authenticated;
create policy devoluciones_parciales_lineas_admin_lectura on privado.devoluciones_parciales_lineas_erp
  for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');

grant select (id, costo_total) on public.movimientos_stock_erp to authenticated;
create policy movimientos_stock_costos_admin_lectura on public.movimientos_stock_erp
  for select to authenticated
  using ((select privado.rol_sistema()) = 'admin');

-- En security_invoker, las políticas anteriores se aplican al consultar las vistas.
alter view public.empresa_publica set (security_invoker = true);
alter view public.empresa_logo_publico set (security_invoker = true);
alter view public.ventas_demo_ruc_erp set (security_invoker = true);
alter view public.ajustes_devolucion_parcial_erp set (security_invoker = true);
alter view public.acumulado_devolucion_erp set (security_invoker = true);
alter view public.costos_recuperados_devolucion_erp set (security_invoker = true);

# ERP Fase 1 — procedimiento condicionado de paso a producción

**SOLO DOCUMENTO. NO EJECUTAR AHORA.** No es autorización de despliegue, fusión, migración, carga de datos ni restauración. Rama de trabajo `feat/erp-fase-1-catalogo-cotizaciones`. Base `feat/sistema-fase-2`. Referencia validada: [CI 46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414), commit `a0e96cf54977398c776f1075f42f0e0154b3e4d2`. Solo cuatro migraciones ERP nuevas. El punto 14 y la aprobación de administración siguen pendientes.

## 1. Puertas de autorización (GO / NO GO)

No iniciar mientras falte cualquiera:

- [ ] Punto 14 confirmado explícitamente tras [prueba manual](ERP-FASE-1-PRUEBA-MANUAL.md), incluido PDF.
- [ ] Admin responsable aprueba semántica del precio histórico, topes de descuento, correlativos, política de acta de ingreso, plantillas y fecha de corte.
- [ ] CI completo verde en commit aprobado; revisión de diferencia respecto de base y de historial de migraciones. Identificar exactamente proyecto, rama Supabase, entorno Vercel y SHA. La rama de código no equivale a rama de base de datos.
- [ ] Export real conciliado y ensayo en copia aislada aprobado; no basta el ensayo sintético de CI.
- [ ] Respaldo recuperable probado, procedimiento de restauración y responsables de BD/aplicación/administración asignados, ventana de mantenimiento, tiempo de recuperación y pérdida tolerable acordados.
- [ ] Aprobación separada explícita para aplicar migraciones, apertura real, promoción de aplicación y reapertura de escrituras. No se presume que aprobar este documento autoriza dichos actos.

## 2. Respaldo previo y corte

1. Inventariar versión de aplicación y despliegue anterior, variables por entorno, configuración Auth (MFA, SMTP, redirects), esquema, funciones, RLS/grants, extensiones, buckets y objetos. No copiar claves a Markdown, Git o capturas.
2. Preparar export original de ERP 360 Pro (Productos, Stock, Config y otros registros de conciliación); conservarlo inalterado, cifrado y con hash SHA-256, fecha, origen y responsable. Trabajar en una copia. No publicar datos de clientes.
3. Crear respaldo de base consistente que cubra esquema, datos, roles/grants pertinentes, historial de migraciones y Auth conforme al mecanismo soportado por el proyecto; guardar copia de objetos Storage y manifiesto (ruta, tamaño, checksum) por separado. Un respaldo de PostgreSQL por sí solo no recupera bytes de Storage. Registrar punto de restauración/PITR si disponible, IDs y ubicación privada. Verificar alcance con operador Supabase; no asumir que una rama copia Auth, Storage o datos.
4. Restaurar en un destino aislado y comprobar conteos, muestras y acceso antes de autorizar el corte. Guardar versión de aplicación compatible con el esquema anterior y procedimiento de recuperación de acceso.
5. Durante la ventana autorizada: suspender escrituras en ERP anterior, web/API, trabajos y operadores; capturar respaldo final y export de corte consistente. Comparar con ensayo previo; cualquier diferencia no explicada obliga a repetir conciliación. Mantener una sola fuente de verdad, sin doble escritura.

## 3. Ensayo en rama Supabase aislada con copia del export real

- Crear rama de pruebas de Supabase o proyecto temporal equivalente, **no la rama principal ni el proyecto de producción**. Confirmar URL/ref y credenciales separadas. Si branching no copia datos o no está disponible, restaurar/cargar una copia en proyecto aislado. No usar datos reales en GitHub Actions, seeds públicos ni previews accesibles sin autorización. Reducir o seudonimizar datos personales cuando no sean necesarios; conservar relaciones y valores de conciliación, aplicar acceso mínimo y caducidad.
- Reproducir el esquema base y su historial de migraciones exacto; no volver a ejecutar migraciones antiguas ya aplicadas. Desactivar emails externos, webhooks y servicios fiscales en ensayo. Usar cuentas ficticias por rol y MFA de prueba.
- Colocar copia autorizada de los HTML de export en `legacy-data/` privado. Ejecutar **en ensayo** `npm run import:legacy -- --dry-run`. Revisar `legacy-data/import-reporte.json`; resolver filas rechazadas, huérfanos, duplicados y formato de decimales; no usar `--allow-orphan-stock` para omitir incidencias sin autorización. El importador actual procesa empresa, productos y existencias; no migra automáticamente todo el histórico de clientes, créditos u órdenes. Si la copia restaurada ya contiene datos, compararlos; no sobreescribirlos con un snapshot no conciliado.
- Si el stock base está vacío, planificar la primera apertura una vez tras las cuatro migraciones; si contiene existencias, conciliar **antes de la migración 2**, porque convierte automáticamente esas filas a movimientos de apertura y cierra el indicador. No cargar dos veces ni utilizar un export antiguo para sustituir saldos vivos.
- Registrar conteos y exportar comparación por ID de origen, almacén, importes y hashes. Ensayar aplicación, prueba posterior y reversión sobre copia, incluida comprobación de que la reversión 2 conserva costos y stock y rechaza operaciones posteriores. Para el ensayo real usar la guía de seguridad y un operador autorizado; la suite automatizada solo admite localhost desechable.

## 4. Conciliación obligatoria de stock antes de apertura

| Control | Condición de autorización |
|---|---|
| Identificadores de productos y existencias | No duplicados, relaciones válidas, correspondencia con export y almacenes |
| Stock negativo | Revisar cada saldo, verificar con conteo físico/documentos, explicar y corregir en origen/copia antes del corte; excepción histórica solo con aprobación escrita, saldo exacto y plan de conciliación, sin habilitar negativos globalmente por comodidad |
| Existencias ligadas a servicios o combos sin control | Identificar y separar de existencias operativas; conciliar en origen si son errores; conservar trazabilidad de cualquier exclusión o excepción histórica. No reclasificar servicio como almacenable para forzar ajuste |
| Precisión | Cantidades hasta cuatro decimales, costos hasta cuatro, precios nuevos hasta dos; resolver incompatibilidades antes de migrar, sin redondeo silencioso |
| Existencias por almacén | Comparar por producto y almacén, no solo total agregado; confirmar almacén principal y códigos |
| Costos | Comparar costo por legacy_id y nulos; no sustituir desconocidos por cero sin acuerdo; conciliar precios con/sin IGV |
| Apertura | Una fila de apertura por existencia histórica, saldo anterior cero, cantidad y saldo final iguales a saldo conciliado; no duplicar ni editar directamente |

Consultas de diagnóstico **solo lectura**, para revisar en ensayo y, si se autoriza, en la captura del corte:

```sql
-- Antes de la migración 2: detectar saldos negativos, servicios y relaciones rotas.
select e.legacy_id, e.producto_legacy_id, e.almacen_legacy_id,
       e.fisico, p.nombre, p.tipo
from public.existencias e
left join public.productos p on p.legacy_id=e.producto_legacy_id
where e.fisico<0 or p.legacy_id is null or p.tipo is distinct from 'almacenable'
order by e.legacy_id;

select producto_legacy_id, almacen_legacy_id, count(*)
from public.existencias
group by 1,2 having count(*)>1;

select legacy_id, fisico from public.existencias
where fisico<>round(fisico,4) or abs(fisico)>=1000000000000;

-- Antes de migración 1, mientras existe productos.costo.
select legacy_id,costo,precio_minorista from public.productos
where (costo is not null and (costo<0 or costo<>round(costo,4)
       or costo>=1000000000000))
   or (precio_minorista is not null and
       (precio_minorista<0 or precio_minorista<>round(precio_minorista,2)));
```

El código conserva anomalías históricas para conciliación y no impide por sí solo su apertura: **el control administrativo previo es indispensable**. Si ya existe stock al aplicar migración 2, se sella automáticamente. Si no hay existencias, queda pendiente hasta importar el snapshot autorizado. Una segunda importación produce diferencias, no actualiza existencias ni costos de productos existentes; no es un mecanismo de corrección de saldos. No ejecutar `cerrar_apertura_legacy_erp` salvo que administración confirme que no hay stock histórico que cargar. No tocar existencias directamente, no deshabilitar triggers ni reabrir bandera.

## 5. Orden exacto de las cuatro migraciones (futuro, condicionado)

| Orden | Archivo de supabase/migrations | Control antes de avanzar |
|---|---|---|
| 1 | 20261202050000_erp_catalogo_config.sql | Catálogo/categorías/configuración; costos copiados sin perder nulos ni decimales. No exponer aplicación en estado intermedio. |
| 2 | 20261202050001_erp_apertura_stock.sql | Retira productos.costo, reemplaza importador, crea almacenes/kardex/protección. Apertura automática de saldos existentes si los hay; conciliación aprobada antes de aplicar. |
| 3 | 20261202050002_erp_cotizaciones_ordenes.sql | Revisiones, tasa histórica 18%, historial, correlativos y órdenes; verificar totales originales. |
| 4 | 20261202050003_erp_actas_evidencias.sql | Checklist, relación a orden, políticas Storage privado e inicio/cancelación. |

Usar mecanismo de migraciones soportado, con historial y confirmación explícita del destino y revisión de plan; no aplicar scripts sueltos sin registrar versiones. Mantener aplicación fuera de servicio hasta completar esquema y versión compatibles. No modificar las siete migraciones antiguas. Si falla una migración, detener, registrar estado real e historial, no saltar ni repetir a ciegas.

## 6. Conteos, reconciliación y evidencia antes/después

Guardar resultados en un archivo privado por corte, con fecha, SHA, ref, operador y fase. Ejecutar el mismo conteo antes/después de cada paso:

```sql
select 'productos' tabla,count(*) n from public.productos
union all select 'existencias',count(*) from public.existencias
union all select 'clientes',count(*) from public.clientes
union all select 'vehiculos',count(*) from public.vehiculos
union all select 'visitas',count(*) from public.visitas
union all select 'actas',count(*) from public.actas
union all select 'cotizaciones',count(*) from public.cotizaciones
union all select 'ordenes_trabajo',count(*) from public.ordenes_trabajo
union all select 'mantenimientos',count(*) from public.mantenimientos;
```

Si el nombre de una tabla de un entorno anterior difiere, contrastar con el esquema real antes de ejecutar la consulta; no tratar un error como cero filas. Capturar perfiles, empresa y demás tablas existentes en un inventario adicional. Las ocho tablas principales no deben perder filas durante las migraciones; cambios por carga autorizada posterior se contabilizan aparte. Auditoría puede crecer por migraciones. No usar solo totales de cantidad como evidencia de equivalencia de datos.

Antes: exportar en privado `productos(legacy_id,costo,precio_minorista)`, `existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico)`, cotizaciones (id, visita_id, subtotal, igv, total), órdenes, actas y relaciones. Después: comparar por IDs con `productos JOIN producto_costos`, existencias y originales históricos. Comparar también nulos, valores individuales y sumas de importes. Tras completar 4 migraciones y antes de abrir operación, si hay stock histórico:

```sql
select p.legacy_id,c.costo,p.precio_minorista
from public.productos p left join public.producto_costos c on c.id=p.id
order by p.legacy_id;

select p.legacy_id from public.productos p
left join public.producto_costos c on c.id=p.id where c.id is null;

select e.legacy_id,e.producto_legacy_id,e.almacen_legacy_id,e.fisico,
       count(k.id) filter(where k.tipo='apertura') aperturas,
       coalesce(sum(k.cantidad),0) saldo_kardex
from public.existencias e left join public.movimientos_kardex k on k.existencia_id=e.id
group by e.id,e.legacy_id,e.producto_legacy_id,e.almacen_legacy_id,e.fisico
having count(k.id) filter(where k.tipo='apertura')<>1
    or coalesce(sum(k.cantidad),0)<>e.fisico;

select apertura_legacy_cerrada from public.configuracion_erp where clave='principal';
select count(*) from information_schema.columns
where table_schema='public' and table_name='productos' and column_name='costo';

select id,visita_id,subtotal,igv,total,tasa_igv,estado,heredada
from public.cotizaciones where heredada order by id;
```

Esperado: sin productos sin fila de costo (costo puede ser NULL), sin discrepancias kardex/apertura, columna antigua ausente, históricos con tasa 18% e importes idénticos. Comprobar historial inicial por cotización, vínculo de órdenes y actas, perfiles/roles, bucket privado, límite de tamaño y MIME; comparar con export y snapshots antes de dar GO. Si base sin stock, la conciliación final de apertura corresponde a la primera carga autorizada.

| Tabla / control | Antes | Después 1 | Después 2 | Después 3 | Después 4 | Diferencia justificada / firma |
|---|---|---|---|---|---|---|
| productos / costos | | | | | | |
| existencias / apertura | | | | | | |
| clientes / vehículos | | | | | | |
| visitas / actas | | | | | | |
| cotizaciones / órdenes | | | | | | |
| importes / históricos | | | | | | |
| Auth / Storage / permisos | | | | | | |

## 7. Prueba rápida posterior y apertura de operación

En ensayo realizar flujo completo con el guion manual y API CI local. En producción, solo después de autorización, mantener escrituras cerradas y ejecutar inicialmente comprobaciones **de lectura**: login/MFA de cuentas autorizadas, menú, consulta de catálogo y costo solo admin, vendedor/caja sin costo, mecánico sin cotizaciones/precios y sin orden/evidencia ajena, histórico, saldos, descarga PDF autorizada, rechazo anónimo, contrato público sin cambio. No ejecutar seeds ni `test:erp-api` contra producción; crean/modifican datos.

Si se aprueba una prueba de escritura real, usar un caso empresarial autorizado e identificado, motivo y auditoría; no insertar documentos ficticios, borrar registros o consumir correlativos sin decisión explícita. Comprobar generación de cotización, orden, acta y ajuste únicamente en alcance aprobado. Una vez que haya operaciones, el rollback destructivo deja de ser opción normal. Abrir servicio solo tras conciliación, verificación de versión de aplicación compatible, firma de responsables y autorización de reapertura. Vigilar errores, Auth, permisos, latencia y divergencias sin registrar secretos/datos personales. Detener nuevas escrituras ante exposición de costos, inconsistencias de saldos o documentos, fallo de MFA/Storage, errores de migración o pérdida de integridad.

## 8. Plan de reversión (decisión explícita; no ejecutar aquí)

1. Cerrar escrituras, preservar evidencia, tomar respaldo del estado fallido y determinar qué versiones se aplicaron. Nunca forzar DROP, desactivar guardas ni descartar datos nuevos.
2. Si no hubo operaciones nuevas ni cambios de negocio desde el corte, y el ensayo de reversión es satisfactorio, revertir solo las migraciones aplicadas, en orden inverso con scripts `supabase/rollback/` del commit aprobado:
   - 20261202050003_erp_actas_evidencias.sql
   - 20261202050002_erp_cotizaciones_ordenes.sql
   - 20261202050001_erp_apertura_stock.sql
   - 20261202050000_erp_catalogo_config.sql
3. La reversión 4 bloquea si hay actas/evidencias nuevas o bucket no vacío. Retirar un bucket vacío únicamente por Storage API tras confirmar reversión SQL y respaldo, nunca DELETE de storage.buckets. La reversión 3 rechaza nuevos documentos/correlativos/anulaciones. La reversión 2 restaura productos.costo desde producto_costos y bloquea si hay ajustes/operaciones auditadas; verificar costos antes de revertir 1. La reversión 1 bloquea operaciones de catálogo/configuración. Además de guardas automáticas, revisar cualquier operación de negocio nueva (clientes, visitas, mantenimientos, cambios de Auth, importaciones); un guard exitoso no sustituye esa inspección.
4. Si una guarda rechaza, hubo operaciones posteriores o existe duda sobre pérdida de información: NO continuar reversión destructiva. Preferir corrección hacia adelante con aprobación. Si restaurar respaldo/PITR es imprescindible, conciliar operaciones posteriores y recuperar Auth/Storage/archivos mediante mecanismo soportado. Documentar pérdida potencial y obtener autorización explícita.
5. Tras rollback o restauración, conciliar esquema, historial de migraciones mediante procedimiento soportado (sin manipularlo manualmente a ciegas), conteos, costos, stock, documentos, Auth/Storage y desplegar únicamente la versión compatible anterior. Repetir prueba rápida de lectura; reapertura requiere aprobación separada.

## 9. Registro de decisión

| Responsable | Decisión y fecha |
|---|---|
| Administradora (parámetros y export conciliado) | Pendiente |
| Responsable técnico (CI/visual/ensayo/backup) | Pendiente |
| Operador Supabase (destino/plan/restauración) | Pendiente |
| Autorización migración y apertura | No otorgada |
| Autorización promoción/fusión | No otorgada |
| Autorización reapertura | No otorgada |

Resultado: procedimiento preparado, no ejecutado. No se inicia Fase 2.

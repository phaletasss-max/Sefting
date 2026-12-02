# ERP — Fase 2: inventario y kardex

Rama: feat/erp-fase-2-inventario-kardex. Base técnica verde: c22f744e8b4940f12a691398e0f11331ece49339 (CI 46955608051). Fase 1 punto 14 pendiente; trabajar únicamente en desarrollo. No autoriza fusión ni producción.

## Plan y criterios

- 2.1 Almacenes: alta/edición/inactivación controlada; almacén principal o saldo no cero impide inactivación. Sin borrado.
- 2.2 Documentos de entrada/salida/transferencia: UUID de solicitud idempotente, actor y motivo, una transacción, kardex inmutable, almacén destino sin duplicar saldos, permisos admin. Transferencia conserva cantidad total. Reversión compensatoria explícita (no borrar, no modificar original; no revertir dos veces). Apertura histórica debe estar cerrada. Stock negativo respeta configuración existente.
- 2.3 Kardex con filtros y paginación, historial y consulta por almacén; pruebas de API y concurrencia.
- 2.4 Valorización: promedio ponderado por producto/almacén, costo de entrada explícito, costo de salida y transferencia conservado, conciliación de saldos/costos iniciales nulos/negativos; no asumir costo cero ni usar precio comercial. Pendiente decisión sobre saldo inicial y negativos.
- 2.5 Consumo automático al iniciar trabajo (propuesta, no activado): almacén definido, cantidades del snapshot técnico, bloqueo si insuficiente, atomicidad con estado de orden, idempotencia, reversión explícita aprobada y cancelación coherente. No consumir órdenes históricas retroactivamente. Definir si la empresa prefiere salida al inicio o al confirmar entrega de materiales.
- 2.6 Pruebas de reversión, concurrencia, acceso directo, regresión Fase 1, UI escritorio/móvil y CI completo. No cerrar fase sin evidencia.

## Primer incremento

Migración 20261202060000 agrega documentos_stock y referencias de kardex, RPC de movimientos, reversión y almacenes, y consulta de kardex. Conserva apertura y ajustes anteriores. Las operaciones comparten el bloqueo transaccional del importador y ajustes. Reversión de documento bloqueada si no hay saldo suficiente salvo configuración de negativos; no implica cancelación de orden. La reversión de esquema se bloquea ante documentos nuevos; almacenes creados permanecen por compatibilidad con fase 1. Valorización y consumo de orden no están implementados en este incremento.

## Ruta restante (plan, no implementación)

Fase 3: proveedores, compras y recepción que invoque entradas con costo; Fase 4: caja/tesorería y cierres; Fase 5: facturación electrónica, series fiscales y reconciliación tributaria; Fase 6: cuentas por cobrar/pagar y pagos parciales; Fase 7: reportes de gestión y estado efectivo de cotizaciones; Fase 8: importación final, conciliación, ensayo y salida controlada. Cada fase en rama independiente con migraciones, RLS, pruebas, documentación y aprobación antes de avanzar. Mantener fase 1 visual pendiente. Ninguna fase posterior se declara ejecutada.

## Segundo incremento: valorización

Migración 20261202060001. Promedio ponderado por saldo físico (producto y almacén, sujeto a conciliación de duplicados). Valores internos a 8 decimales, costo de entrada hasta 4; presentación en PEN a 2 decimales. La entrada exige costo unitario explícito, no usa precio minorista. La transferencia conserva exactamente el valor de salida en el destino. La salida utiliza el promedio del saldo; al agotar saldo retira el valor residual. El historial de movimientos previos a esta migración no se reescribe. Los saldos existentes se inicializan con costo de catálogo como referencia histórica, no como costo fiscal certificado. Saldos negativos, servicios y costos desconocidos quedan sin conciliar (NULL, no cero). Los movimientos físicos pueden seguir registrándose en saldos sin valor; no se inventa su valor. Ajustes positivos usan el promedio/referencia existente. Una reversión valorizada requiere que el movimiento original sea el último en cada saldo afectado; si no, se exige conciliación administrativa, sin alterar el historial. La reversión de esquema se bloquea tras movimientos valorizados. Acceso exclusivo admin a costos y valores. La alerta por saldo bajo de la pantalla es orientativa por almacén; el mínimo de catálogo es por producto, pendiente de confirmar la semántica definitiva.

UI: /sistema/inventario/valorizacion. Prueba nominal F2-04 añadida; CI pendiente. No se afirma que la valorización fiscal esté cerrada ni que se haya conciliado el export real.

## Tercer incremento: consumo por orden

Migración 20261202060002. Configuración exclusiva admin con almacén activo; consumo desactivado por defecto, sujeto a aprobación administrativa. Al iniciar una orden nueva, la base agrupa los materiales del snapshot por producto y exige saldo único, suficiente y valorizable en el almacén configurado. No consume servicios, no modifica órdenes históricas, no inicia si falla un movimiento; doble inicio no duplica kardex. No permite negativo para consumo incluso si se habilitaron negativos físicos. El flujo original de acta cerrada se mantiene. Cancelación ordinaria con kardex continúa bloqueada. Para orden en proceso, admin puede registrar devolución compensatoria y cancelar en una transacción explícita, con motivo, sin movimientos posteriores en los saldos afectados, sin borrar originales. No se permite esta reversión una vez finalizada/entregada; conciliación manual en otros casos. El valor de devolución es el costo histórico original. Saldos negativos o sin costo conciliado bloquean documentos nuevos valorizados; ajustes históricos permanecen físicos y no inventan costos. Pruebas concurrentes API incorporadas; pendientes resultados. UI: /sistema/config y /sistema/taller/orden/[id].

## Conciliación y alertas

El origen referencial se conserva hasta conciliación explícita o una entrada a saldo cero con costo confirmado. Admin puede conciliar un saldo no negativo con costo confirmado y motivo/fuente; se registra evento inmutable, sin cambiar cantidad y sin modificar movimientos históricos. No permite revalorizar un saldo ya operativo mediante ese RPC; los ajustes contables futuros son un flujo separado. La reversión no puede atravesar una conciliación de costo. Alertas por mínimo global de producto, incluyendo productos sin saldo, visibles para admin, vendedor y caja, sin costos. La alerta por saldo de almacén permanece únicamente orientativa.

## Estabilización y prioridad revisada (02/12/2026)

El usuario prioriza terminar inventario y luego facturación electrónica. Compras, caja, cuentas y reportes quedan pospuestos. CI [46960173195](https://github.com/phaletasss-max/Sefting/actions/runs/46960173195): api-local SUCCESS, incluyendo las 13 aceptaciones de Fase 1, transferencia/reversión concurrentes y consumo de orden concurrente. Code falló únicamente en F2-04 (42501: lectura directa de existencias no concedida). La prueba ahora usa el RPC autorizado de valorización, mantiene todos los importes esperados, y añade rechazo explícito a vendedor. Se refuerza la verificación de valorización en API real. Pendiente confirmación del siguiente run y revisión visual. No se otorgan nuevos permisos sobre existencias.

## Validación técnica final

[CI 46961445861](https://github.com/phaletasss-max/Sefting/actions/runs/46961445861), commit `1f8863224855e7fbbda5770d2c37dafb792aec2c`, code y api-local SUCCESS. npm ci, lint, typecheck, test (13/13, 0 fallos), build y contrato público aprobados. PostgreSQL real: regresión Fase 1 con 13/13 casos nominales, apertura y rollback sintético. Fase 2 API real: transferencia/reversión concurrentes, atomicidad y permisos; consumo agrupado, insuficiencia sin avance, inicio concurrente y reversión explícita; costo de entrada, promedio, transferencia valorizada, conciliación y aislamiento de costos. [Code](https://github.com/phaletasss-max/Sefting/actions/runs/46961445861/job/143750308550) · [API](https://github.com/phaletasss-max/Sefting/actions/runs/46961445861/job/143750309313).

Inventario técnicamente aprobado dentro del alcance implementado. No se declara revisión visual ni apertura real conciliada. Mantener consumo desactivado hasta autorización administrativa, confirmar almacén, política de salida y costos históricos. No se ejecuta producción. Facturación se desarrolla por prioridad en rama independiente, sin requerir módulos de compras/caja.

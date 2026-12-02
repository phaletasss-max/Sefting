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

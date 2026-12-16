# PT-20 · Actas de ingreso y salida, y entrega con saldo resuelto

| | |
|---|---|
| Estado | ✅ listo |
| Prioridad | Hecho |
| Zona | Zona 3 · Taller |
| Partes | 2 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: recepción, vehículos, órdenes de trabajo, salida y mantenimientos.

Código actual de la zona:

- Base: `20261202040630_0_taller.sql` (`visitas`, `ordenes_trabajo`, `actas`, `ingresar_visita`, `avanzar_visita`), `20261202040631_0_mantenimientos.sql`, `20261203000200_mantenimiento_desde_vehiculo.sql`, `20261203001200_repuestos_taller.sql`, `20261203002200_actas_revision.sql`, `20261203002300_entrega_con_saldo.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/taller/` (tablero, `vehiculo/[id]`, `visita/[id]`, `formulario-acta.tsx`), `actas/`, y el PDF en `src/lib/sistema/actas-pdf.ts`.
- Tests: `scripts/sistema-taller.test.ts`, `actas-revision.test.ts`, `sistema-mantenimiento.test.ts`, `registro-propietario.test.ts`.

Estados actuales de la visita: ingresado → cotizado → aprobado → en_proceso → listo → entregado.

## Partes

### PT-20.1 ✅ Actas con revisión, firmante y conformidad (2026-12-04)

Acta de ingreso con revisión de 13 puntos, combustible, objetos, llaves y quién entrega. Acta de salida y conformidad con trabajos y productos, conformidad y firmas de ambas partes, en PDF A4. Migración `20261203002200`.

### PT-20.2 ✅ Entrega con saldo resuelto (2026-12-04)

Un trabajo cobrable solo se entrega con la venta pagada o con autorización del administrador. Migración `20261203002300`.

## Terminado

Terminado y publicado el 2026-12-04 (commits `3180929` y `9dce1fc`). Las dos migraciones están aplicadas en producción. Lo que sigue en el taller (fotos, diagrama, firma en pantalla, OT completa) está en PT-16 y PT-21 a PT-23.

## Ampliación solicitada por el negocio (en curso)

El cierre original permanece documentado. Nuevo alcance: PDF compacto de ingreso y conformidad desde detalle de venta, con anexo de inspección opcional. Falta secuencia de aprobación previa al ingreso, ejecución por línea, correlativos y snapshot firmado. Ver [flujo priorizado](../FLUJO_TALLER_PRIORIDAD.md). No declarar la ampliación terminada.

- **Corrección 2026-12-04:** el acta compacta (ingreso y salida) vuelve a listar los puntos de la lista de control con daño o faltante, además de los daños por zona; la visita tiene el botón «Acta detallada». Un acta firmada siempre se imprime: sin logo, razón social o RUC válidos usa el formato detallado, y si la venta tuvo una devolución o cambió después de la entrega se imprime con un aviso en lugar de fallar.

Validación integrada al 2026-12-14: detalle comercial de entrega inmutable; PDFs compacto y detallado usan las líneas reales de la venta, sin precios ni sustitución por trabajos cotizados. Las actas históricas sin snapshot muestran aviso.

Prueba integrada: cotización S/177, servicio realizado S/118 y diferido S/59; el cierre cobra S/118, la entrega exige saldo resuelto y la conformidad solo contiene el servicio realizado. CI y restauración aprobados en la cadena integrada.

PT-16/20: contexto inmutable por evento de firma, referencias de fotos y documentos, historial con anulaciones visibles y copia PDF histórica reconstruida por firma. El archivo tiene SHA-256, manifiesto, acceso limitado, creación no sobrescribible y descarga con verificación de integridad. CI [48893802875](https://github.com/phaletasss-max/Sefting/actions/runs/48893802875) y restauración [48893803008](https://github.com/phaletasss-max/Sefting/actions/runs/48893803008) aprobados.

Limitación explícita: la copia es reconstruida después de firmar; no son los bytes exactos mostrados al firmante. Las huellas de fotos se calculan al reconstruir, no al capturar. No acredita firma digital ni consentimiento criptográfico. Falta captura atómica del documento previo, prueba de Storage/retención real y aceptación autenticada. PT-20 no se cierra todavía.


## Ampliación PT-20 al 2026-12-14 (no cierra el PT)

Integrado en `afbf1fb` y mantenido en HEAD documental `f4ebcda`: snapshot de contexto por evento de firma, historial de anulaciones y copia PDF reconstruida posterior, guardada con SHA-256 y manifiesto. CI de código `48893802875` (281/281, tipos, lint y build) y restauración `48893803008` aprobados para `afbf1fb`. El CI `49326694265` de HEAD documental se encontraba pendiente al corte.

Límite técnico: no se archivan los bytes exactos que vio el firmante antes de firmar; las huellas de fotos se calculan durante la reconstrucción. No afirmar firma digital cualificada ni consentimiento criptográfico. Próximo trabajo: generar una vista previa final inmutable, presentar su hash al firmante y asociar el mismo hash al registro de firma dentro de una única operación transaccional, con almacenamiento privado y prueba de recuperación. Requiere revisar el flujo de firma actual antes de diseñar la migración; no activar en producción.

## Recepción preliminar antes de autorizar (2026-12-16, no cierra el PT)

Migración `20261216120000_recepcion_preliminar` (paquete `aplicar-produccion-recepcion-preliminar.sql`, **pendiente de aplicar en producción**).

- **Recepción:** el formulario del vehículo registra solo kilometraje, combustible, motivo, fallas, observaciones y fotos obligatorias («Registrar recepción»). No lleva lista de control, daños, llaves, firmante ni firmas.
- **Emisión del acta de ingreso:** en la visita, «Emitir acta de ingreso» (`completar_acta`) aparece solo con la cotización aprobada. La base lo exige con un trigger, con el mismo criterio que `avanzar_visita` usa para generar la orden: visita abierta (`aprobado`, `en_proceso` o `listo`, sin salida), cotización vigente aprobada o convertida y OT no cancelada (no basta `visitas.estado`, que puede quedar en `aprobado` tras cancelar la OT). La hora de emisión queda en `actas.revisada_en`, la fija la base y no cambia.
- **Firmas:** la base rechaza firmar el acta de ingreso mientras sea recepción preliminar.
- **PDF:** antes de emitir, se titula «RECEPCIÓN PRELIMINAR». Después muestra la hora de recepción, la de emisión del acta y la de aprobación de la cotización (quién y por qué medio), y nunca presenta una aprobación posterior como anterior. Las actas anteriores dicen «No registrada (acta anterior)».
- **Retiro sin trabajo:** sigue cerrando la visita sin acta de ingreso firmada.
- **Compatibilidad:** la ruta del PDF consulta `revisada_en` aparte, de modo que el código funciona aunque producción no tenga aún la columna; la regla en la base rige al aplicar el paquete.
- **Pruebas:** `ruta-taller`, `actas-revision`, `evidencias-firmas` y `catalogos-editables` cubren el rechazo antes de autorizar, la emisión después y la firma solo del acta emitida.

Pendiente: acta firmada inmutable (bytes exactos del PDF al firmar) y aceptación manual.

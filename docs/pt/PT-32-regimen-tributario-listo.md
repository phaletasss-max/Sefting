# PT-32 · Régimen tributario en todo el ERP

| | |
|---|---|
| Estado | ✅ listo |
| Prioridad | Fase 1 · Núcleo: cotización, caja, bancos, ventas, compras y régimen |
| Zona | Zona 4 · Caja y facturación y Zona 6 · Administración y plataforma |
| Partes | 5 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Hoy el régimen solo se guarda y se muestra:

- Base: `empresa.regimen_tributario` (NRUS, RER, RMT o GENERAL) y `public.actualizar_regimen_tributario(p_regimen)` en `supabase/migrations/20261203001600_dashboard_erp.sql`.
- Código: `src/lib/sistema/regimenes.ts`, el selector en `src/app/(sistema)/sistema/(panel)/regimen-form.tsx` y el dashboard (`resumen-erp.tsx`).
- Comprobantes: `src/lib/sistema/cpe/`, `src/lib/sistema/documentos-venta/`, `supabase/migrations/20261203001400_cpe_ventas.sql`.

El régimen debe cambiar lo que el sistema permite emitir, lo que avisa y lo que exporta.

**Importante:** los topes, formatos y obligaciones cambian con la UIT de cada año y con las normas de SUNAT. **Ningún valor se escribe fijo en el código.** Se guardan como parámetros editables, con su fuente y fecha, y el contador de la empresa los confirma antes de usarlos. Las referencias de abajo son puntos de partida para esa revisión, no valores definitivos.

## Partes

### PT-32.1 ✅ Historial del régimen y parámetros por año

- **Hecho:** migración `20261207040100_regimen_historial` (historial con anulación, parámetros por año con fuente, reemplazo y confirmación del contador; `regimen_periodo_erp`), pantalla `/sistema/regimen` en el grupo Sistema (solo admin) y test `scripts/regimen-tributario.test.ts`. Pendiente del contador: cargar y confirmar la UIT y los topes, y confirmar desde qué mes rige el régimen migrado.

- **Base:** `regimen_empresa_historial (desde, regimen, registrado_por, motivo)` para saber qué régimen regía en cada periodo; los reportes usan el del periodo, no el actual. `parametros_tributarios (anio, clave, valor, fuente, confirmado_por)` con la UIT del año y los topes de cada régimen. Cambiar de régimen pide confirmación y queda en auditoría.
- **Interfaz:** en Configuración, el régimen actual, su historial y la tabla de parámetros del año (solo admin), con una marca de «confirmado por el contador».
- **Test:** `scripts/regimen-tributario.test.ts`: un reporte de un mes anterior al cambio usa el régimen de ese mes.
- **Depende de:** —
- **Hecho cuando:** el historial muestra los cambios y los parámetros del año están cargados y confirmados.

### PT-32.2 ✅ Comprobantes permitidos según el régimen

- **Hecho:** migración `20261207040200_comprobantes_regimen` (disparadores antes de insertar en `cpe_ventas_erp`, `notas_credito_erp` y `documentos_servicio`, sin reemplazar las funciones de emisión; `comprobantes_permitidos_erp()`), selector de la venta y de Facturación filtrado con explicación y aviso para cliente con RUC, y test `scripts/comprobantes-regimen.test.ts`. Sin régimen registrado no se restringe (se avisa). Por confirmar con el contador: si una factura emitida antes de pasar a Nuevo RUS puede corregirse con nota de crédito.

- **Base:** `privado.regimen_vigente()` y una regla en la emisión: con Nuevo RUS no se emiten facturas ni notas de crédito de facturas, solo boletas y tickets; en RER, RMT y General se emiten boleta, factura y notas. La venta a un cliente con RUC bajo Nuevo RUS avisa que no puede llevar factura.
- **Interfaz:** el selector de comprobante en ventas y facturación solo ofrece lo permitido, con la explicación.
- **Test:** con régimen NRUS, emitir una factura se rechaza con un mensaje claro.
- **Depende de:** PT-32.1
- **Hecho cuando:** el sistema no deja emitir un comprobante que el régimen no permite.

### PT-32.3 ✅ Alertas de topes del régimen

- **Hecho:** migración `20261207040300_topes_regimen` con `topes_regimen_erp(vista)` (ingresos sin IGV y compras recibidas del mes y del año contra los topes confirmados del régimen vigente; aviso desde 80 %, alerta desde 100 %), barra «Tope del régimen» en el dashboard (`topes-regimen.tsx`) y test `scripts/topes-regimen.test.ts`. Por confirmar con el contador: si el tope se mide sobre ventas sin IGV y con qué vista (todas o solo con comprobante), y si las compras se cuentan con o sin IGV.

- **Base:** `topes_regimen_erp()` compara los ingresos (y, si aplica, las compras) acumulados del mes y del año con los topes de `parametros_tributarios` del régimen vigente.
- **Interfaz:** en el dashboard, una barra «Tope del régimen» con aviso al 80 % y alerta al 100 %, y la recomendación de consultar al contador.
- **Test:** con ingresos sobre el 80 % del tope cargado, la función marca el aviso.
- **Depende de:** PT-32.1
- **Hecho cuando:** el dashboard muestra cuánto falta para el tope del régimen.

### PT-32.4 ✅ Registro de Ventas y Registro de Compras

- **Hecho:** migración `20261207040400_registros_ventas_compras` con `registro_ventas_erp(periodo)` (boletas, facturas y notas de crédito de producción, régimen del periodo, totales solo aceptados) y `registro_compras_erp(periodo)`; pantalla `/sistema/reportes/registros` con exportación a Excel y test `scripts/registros-tributarios.test.ts` (cuadra con el dashboard en vista RUC). Pendientes: formato PLE o SIRE que indique el contador, cuadre con el proveedor homologado (PT-14.1, en espera) y el IGV de compras, hoy estimado porque el ERP no lo guarda por compra.

- **Base:** `registro_ventas_erp(p_periodo)` y `registro_compras_erp(p_periodo)` con los comprobantes del periodo (tipo, serie, número, fecha, cliente o proveedor con documento, base imponible, IGV, total, estado y notas de crédito que los modifican).
- **Interfaz:** en Reportes, exportar a Excel y al formato que indique el contador (PLE o la propuesta de SIRE). No aplica con Nuevo RUS.
- **Test:** el total del registro de ventas del mes es igual a las ventas con comprobante del dashboard en vista RUC.
- **Depende de:** PT-32.1, PT-14.1 para cuadrar con los comprobantes aceptados
- **Hecho cuando:** el contador importa o revisa un mes exportado y lo aprueba.

### PT-32.5 ✅ Obligaciones del régimen

- **Hecho:** migración `20261207040500_obligaciones_regimen` (tabla editable con rango de ingresos en soles o UIT, enlace a la exportación del ERP, confirmación del contador y retiro con motivo; `obligaciones_empresa_erp(anio)`), pantalla `/sistema/regimen/obligaciones` y test `scripts/obligaciones-regimen.test.ts`. Pendiente del contador: cargar y confirmar las obligaciones reales y decidir si el rango se mide con los ingresos del año en curso (hoy) o del año anterior.

- **Base:** `obligaciones_regimen (regimen, desde_ingresos, hasta_ingresos, obligacion, enlace_reporte)` editable, cargada y confirmada por el contador: qué registros y libros corresponden según el régimen y los ingresos del año (por ejemplo, registros de ventas y compras, libro diario simplificado o contabilidad completa, y el registro de inventario en unidades físicas o valorizado de PT-07.3).
- **Interfaz:** pantalla «Obligaciones del régimen» que lista lo que corresponde a la empresa este año, con enlace a la exportación disponible en el ERP o la indicación de que la lleva el contador.
- **Depende de:** PT-32.1, PT-32.4
- **Hecho cuando:** la gerencia ve qué le exige su régimen y dónde sacar cada registro.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-32-regimen-tributario-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

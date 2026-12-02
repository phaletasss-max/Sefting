# Fase 5 prioritaria — facturación electrónica (Perú)

Rama feat/erp-fase-5-facturacion-electronica. Base de inventario 1f88632, validada posteriormente en [CI 46961445861](https://github.com/phaletasss-max/Sefting/actions/runs/46961445861); sin fusión. Orden de prioridad acordado: inventario y facturación; compras/caja/cuentas/reportes/migración final se posponen. La preparación tributaria no crea movimientos de stock, pagos ni cuentas por cobrar, y no requiere implementar esos módulos primero.

## Primer incremento (interno, NO es emisión)

Preparación desde una orden no cancelada vinculada a cotización aprobada con líneas, preserva emisor/receptor, moneda PEN, cantidades, descuentos, subtotal, IGV y total. Códigos 01 factura y 03 boleta; requiere RUC con formato/dígito de control para factura, DNI o RUC para boleta. Se exige identificación incluso para boletas pequeñas como política conservadora del MVP. El dígito de control no verifica existencia, razón social o estado RUC. Confirmar datos del emisor antes de usar. Forma contado (declaración comercial, no prueba de cobro) o factura crédito con saldo pendiente y una fecha de vencimiento; cuotas múltiples pendientes. Solo operaciones gravadas 18% conciliadas, sin diferencias entre impuesto por línea y base. Otros casos (incluido redondeo especial, gratuitas, exoneradas, inafectas, detracciones, anticipos, exportación) bloqueados hasta mapeo contable. La fecha de preparación NO es fecha de emisión fiscal.

Una preparación activa por orden; UUID idempotente, snapshot inmutable, descartar con motivo admin permite otra preparación sin eliminar historia. No consume serie fiscal, no genera XML firmado, no envía SUNAT ni declara aceptación. No automatiza emisión al aprobar cotización ni al entregar vehículo: la oportunidad de emisión real debe determinarse con administración/contabilidad conforme a la operación. RLS admin/vendedor/caja; mecánico/anónimo sin acceso. El cambio en la rama no altera el esquema de producción.

## Integración posterior y condiciones de activación

1. Confirmar régimen, condición de emisor, SEE aplicable y si ya existe proveedor contratado. No duplicar series usadas fuera del ERP. Si corresponde SEE contribuyente directo: firma digital, certificado seguro, credenciales y SOAP; si SEE-OSE/PSE: contrato y API/sandbox oficial del proveedor, verificar responsabilidades de firma, envío, consulta y retención. No guardar claves en Git, base de datos visible al navegador ni logs.
2. Construir comprobante desde snapshot y confirmar operación real, fecha Lima, identificación, códigos SUNAT de afectación/unidad/operación, forma de pago y cuotas. Validar UBL 2.1, montos y representación conforme a catálogos/reglas vigentes. No fabricar firma, QR, hash fiscal ni CDR.
3. Serie fiscal independiente por tipo y establecimiento, asignación atómica e idempotente; estados internos pendiente/envío incierto/aceptado/observado/rechazado a partir de respuesta auténtica; persistir XML firmado, respuesta original, hash y auditoría en Storage privado. Ante timeout consultar estado por identificador; no generar otra factura automáticamente. No editar emitidos.
4. En sandbox probar factura y boleta; determinar el flujo de boletas individual/resumen diario según SEE. Probar notas de crédito/débito y baja conforme a motivo y plazo aplicable; no sustituir documentos fiscales por descarte interno. Manejo de rechazos y contingencia; asegurar entrega privada al receptor, representación impresa, conservación y consulta. Probar doble click y concurrencia local, nunca estrés contra SUNAT beta.
5. Aprobación contable, pruebas reales sandbox, credenciales y series conciliadas, autorización independiente antes de producción. La aplicación actual es preparación, no emite CPE.

Fuentes oficiales consultadas 02/12/2026:
- https://cpe.sunat.gob.pe/sistema_emision/see_contribuyente
- https://cpe.sunat.gob.pe/informacion_general/operador_servicios_electronicos
- https://cpe.sunat.gob.pe/tipos_de_comprobantes/boleta
- https://cpe.sunat.gob.pe/informacion_general/preguntas_frecuentes
- https://cpe.sunat.gob.pe/guias-y-manuales
- https://cpe.sunat.gob.pe/noticias/servicio-beta-para-realizar-pruebas-ubl-21

CI inicial de facturación 46962194464 detectó TS18047 en selector de orden nullable; se corrigió sin alterar permisos ni pruebas. Pendiente resultado de siguiente ejecución.

No se seleccionó proveedor, no se ejecutó sandbox externo y no se utilizaron datos reales.

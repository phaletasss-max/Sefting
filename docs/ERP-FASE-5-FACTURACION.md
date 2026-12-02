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

## Emisión de prueba: adaptador NubeFact

Se agregó migración 20261202090001 y acción exclusiva admin con MFA. La reserva crea una serie y número **demo** únicos en la base de pruebas y persiste el JSON exacto antes de llamar al proveedor. El doble clic no reenvía; si hubo timeout, cierre del proceso o respuesta no persistida, solo se puede consultar el mismo identificador. La respuesta se registra desde el servidor con service role, no por usuarios del navegador; aceptación demo exige HTTP 2xx, indicador booleano verdadero, código 0 y coincidencia tipo/serie/número. La respuesta no implica validez fiscal ni verificación independiente del CDR. No se usa la serie de producción.

Alcance inicial de envío: factura/boleta, PEN, contado, operaciones gravadas sin descuento, unidades mapeadas NIU/ZZ/LTR/KGM y montos unitarios conciliados. Crédito y descuento siguen disponibles solo en preparación; se bloquea su envío hasta homologar el mapeo con el proveedor. La API seleccionada delega XML, firma, representación y CDR al proveedor; el ERP conserva JSON de solicitud y respuestas, aún no descarga los archivos originales a Storage. No existe envío a endpoint de producción.

### Activación del sandbox (NO ejecutar con datos reales)

1. Solicitar cuenta demo propia en https://www.nubefact.com/integracion y confirmar la ruta HTTPS que suministre el proveedor. El adaptador permite únicamente api.pse.pe/api/v1/<identificador> (confirmar que corresponde al sandbox de esa cuenta; si difiere, revisar el contrato y adaptar de forma explícita, no sustituir por endpoint real). No reutilizar tokens públicos de ejemplos. Confirmar autenticación con manual oficial; el adaptador utiliza Authorization: Token token="...".
2. Usar Supabase aislado con datos ficticios y emisor autorizado de pruebas, nunca restaurar clientes reales para este ensayo. Definir series demo nuevas y exclusivas para este ERP, nunca compartidas con otro sistema ni reiniciar su contador. Si ya hay comprobantes en esas series, no activar hasta conciliar.
3. Configurar exclusivamente en entorno de pruebas las variables de .env.example (CPE_MODO=demo, CPE_DEMO_URL, CPE_DEMO_TOKEN, CPE_DEMO_RUC, CPE_DEMO_SERIE_FACTURA, CPE_DEMO_SERIE_BOLETA, CPE_DEMO_SUPABASE_URL igual a NEXT_PUBLIC_SUPABASE_URL aislada, CPE_DEMO_RECEPTOR_DOCUMENTOS lista de identificadores ficticios autorizados, SUPABASE_SERVICE_ROLE_KEY). Vercel production se rechaza. Nunca enviar claves por chat ni guardar en Git. Confirmar que el servicio no envía correos al cliente.
4. Preparar cotización de ensayo con un filtro ficticio de S/50 más IGV, aprobar y crear orden. Preparar factura a receptor RUC autorizado de prueba o boleta DNI de prueba. En detalle, ingresar EMITIR DEMO y pulsar Emitir en sandbox. Comprobar estado, serie y número y respuesta auténtica en cuenta demo. Verificar XML/PDF/CDR en portal del proveedor; no atribuir validez real a un documento demo. Si falla, consultar el mismo documento, sin generar otro.
5. Antes de producción, homologar dirección/requisitos del receptor, descuentos, créditos y cuotas, catálogos, otros impuestos/regímenes, CDR/XML/PDF originales, notas, bajas, series existentes, firma y responsabilidades del proveedor; revisión contable y autorización expresa.

Fuentes: manual de integración JSON enlazado por https://www.nubefact.com/integracion y SEE-OSE https://cpe.sunat.gob.pe/informacion_general/operador_servicios_electronicos. El manual enlazado no se pudo recuperar completo en esta sesión; se utilizó el contrato público de ejemplos y se exige confirmar la versión exacta en la cuenta sandbox. Pruebas locales usan transportes simulados sin red; no se realizó ninguna llamada externa ni emisión real.

## Custodia privada de artefactos de prueba

Migración 20261202090002: bucket cpe-demo-privado (8 MiB por archivo, PDF/XML/ZIP), hash SHA-256 y metadatos inmutables, acceso admin, URL firmada de 60 segundos. Se recuperan únicamente enlaces de una respuesta que coincide con tipo/serie/número y aceptación demo, restringidos a la misma cuenta y origen de la URL configurada, sin redirecciones. Se comprueba tamaño y firma básica del tipo; no se certifica firma XML o contenido del CDR. Si el proveedor devuelve archivos desde otra ruta/origen o un formato distinto, quedan pendientes y deben homologarse con el contrato sandbox real. Se conserva el intento, no se vuelve a emitir. Registro de archivo requiere objeto existente en Storage; conflicto de contenido no sobreescribe. Descarte bloqueado después de reservar emisión. Pruebas con bytes ficticios, sin red del proveedor. CI 46963469007 falló por tipo ProcessEnv de fixture y arranque de contenedor; se corrigió el tipo, pendiente nueva ejecución. El manual JSON oficial está enlazado desde https://www.nubefact.com/integracion; los nombres de enlaces se contrastaron con ejemplos públicos. Falta homologación real, archivos auténticos y validación tributaria.

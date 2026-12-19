# Activación de SUNAT para Sefting

En el sistema, Configuración → Facturación electrónica (SUNAT) muestra el estado de la conexión, la prueba de conexión y los pasos para cargar la ruta y el token del proveedor. Usa esta lista con la administradora y la contabilidad de Sefting. Confirma requisitos, plazos, catálogos y formatos vigentes en la modalidad elegida antes de activar el envío. El módulo debe poder operar en modo interno mientras se resuelven estos puntos.

## Dos modos de emisión (PT-14.5)

- **Manual en SUNAT (predeterminado):** la venta prepara la boleta o factura, la persona la emite con la Clave SOL en el portal de SUNAT y registra en el ERP la serie, el número, la fecha, el PDF y el XML. No necesita proveedor ni variables. El borrador del ERP no tiene validez tributaria: al cliente se le entrega el PDF de SUNAT.
- **Proveedor autorizado (API):** el resto de esta guía.

Finanzas → General y declaración compara todas las ventas del mes con lo emitido. La tasa del pago a cuenta de renta la indica el contador.

## Confirmar antes de integrar

| Información                                           | Quién valida                  | Acción                                                                                                                                                          |
| ----------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RUC, razón social, domicilio fiscal y establecimiento | Administración y contabilidad | Confirmar con la ficha actual del emisor. Comparar con `empresa` sin asumir que todo dato público coincide con el fiscal.                                       |
| Modalidad autorizada y proveedor si corresponde       | Administración y contabilidad | Confirmar si se usará SEE desde los sistemas del contribuyente u otra modalidad autorizada. Si hay OSE o PSE, confirmar responsabilidades, alcance y ambientes. |
| Series y último correlativo tributario                | Contabilidad                  | Inventariar series vigentes y última emisión por tipo. Confirmar cómo se inicia cada serie en el ERP.                                                           |
| Afectación tributaria de cada servicio                | Contabilidad                  | Acordar tipos de afectación, unidades, descuentos, adelantos, moneda, redondeo y régimen aplicable.                                                             |
| Reglas del receptor                                   | Contabilidad                  | Confirmar documentos obligatorios según tipo de comprobante, importe y excepciones vigentes.                                                                    |
| Credenciales de prueba y producción                   | Administradora                | Usar el canal seguro de configuración del servidor. Confirmar propietario, permisos y procedimiento de rotación.                                                |
| Firma y certificado, si corresponde                   | Administración y proveedor    | Confirmar quién firma, qué certificado se usa, su vigencia y su renovación.                                                                                     |
| Entrega y períodos de conservación                    | Administración y contabilidad | Confirmar canal de entrega al cliente, plazos de remisión y acceso a documentos y constancias.                                                                  |

## Pruebas antes de habilitar producción

- [ ] Se confirmó la modalidad del emisor y quién valida, firma y conserva cada artefacto.
- [ ] Una factura de servicio de prueba devuelve la respuesta esperada. Se descargan XML, representación PDF y constancia cuando corresponda.
- [ ] Una boleta de servicio sigue la vía de remisión elegida. Si aplica un resumen o ticket, se consulta hasta confirmar el resultado.
- [ ] Una nota vinculada referencia correctamente un documento de prueba. Se revisan rechazo, observación y baja cuando la modalidad los contemple.
- [ ] Se prueban documento de receptor inválido, importes con redondeo y duplicación de envío por timeout.
- [ ] Los reintentos respetan los plazos y el identificador del comprobante. Los rechazos quedan visibles para corrección y consulta.
- [ ] El correo de prueba llega a un destinatario autorizado, con acceso a archivos y trazabilidad de entrega.
- [ ] Se comprueba que mecánica no puede abrir un PDF fiscal ni leer importes a través de los endpoints.
- [ ] Contabilidad concilia los totales, las series y el resultado del proveedor con lo registrado en el ERP.

## Puesta en marcha

Primero aprueba la conciliación y el entorno. Retira credenciales de prueba de la configuración de producción y registra las correspondientes al emisor por un canal seguro. Habilita el envío con una acción explícita de administración con MFA. Revisa el primer comprobante autorizado y su consulta de validez. Si hay discrepancias, pausa nuevos envíos y concilia los documentos pendientes antes de reanudar. Conserva la operación interna para que el taller pueda seguir trabajando.

## Fuentes oficiales

- [SEE desde los sistemas del contribuyente](https://cpe.sunat.gob.pe/sistema_emision/see_contribuyente)
- [Sistema de Emisión mediante OSE](https://cpe.sunat.gob.pe/informacion_general/operador_servicios_electronicos)
- [Factura y notas vinculadas](https://cpe.sunat.gob.pe/tipos_de_comprobantes/factura)
- [Boleta de venta electrónica](https://cpe.sunat.gob.pe/tipos_de_comprobantes/boleta)

## Archivo de comprobantes (PT-14.3)

Configura `CPE_ARCHIVOS_ORIGENES` en servidor con los orígenes HTTPS exactos de archivos del proveedor homologado, separados por comas (sin rutas, sin comodines). Solo dominios públicos confiables administrados por el proveedor; no apuntar a hosts privados ni DNS controlado por terceros. No se reenvía el token PSE. El botón Archivar recupera una copia de hasta 8 MiB, no sobrescribe, no emite. Valida con XML, CDR y PDF de prueba, y revisa firma/identidad fiscal por el proveedor antes de habilitarlo en producción.

## Consulta automática (candidata PT-14.4)

Mantener `CPE_CONSULTA_AUTOMATICA` sin configurar hasta homologación y prueba de la cuenta PSE. `CRON_SECRET` debe tener al menos 32 caracteres. El endpoint GET `/api/cron/consulta-fiscal` requiere Authorization Bearer con ese secreto, procesa máximo 3 pendientes PSE del ambiente, no genera comprobantes. No se incluye un cron activo en Vercel; el responsable debe configurarlo al montar, verificar la cuenta del proveedor y revisar documentos sin proveedor conocido manualmente. No cambiar de cuenta PSE con pendientes sin conciliar.

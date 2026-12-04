# Contrato propuesto: cotización XML comercial

Pendiente de implementación tras PT-03.1/2. No es un CPE, UBL ni un documento para enviar a SUNAT.

Una única versión registrada debe alimentar PDF, XML y vista de detalle, sin recalcular importes en el navegador. Propuesta: XML UTF-8 con raíz Cotizacion, atributo versionEsquema, identificador/correlativo, versión comercial, origen y estado; Emisor (razón social, RUC, contacto), Cliente, Vehiculo opcional, fechas y vigencia, Lineas con identificador de catálogo opcional, descripción, cantidad, unidad, precio, descuento, afectación y totales en PEN; condiciones, garantía y totales oficiales de base.

Escapar caracteres XML, validar con un esquema versionado, mantener acceso autenticado, no incluir datos internos de costo ni credenciales. Evitar DTD y entidades externas al importar. El PDF conservará el logo y diseño actual; no se necesita XML para imprimir. La firma o XML fiscal sigue el flujo CPE existente, separado. Ejemplos futuros deben usar solo datos ficticios.

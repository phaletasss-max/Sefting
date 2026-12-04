# Pendientes

- Confirmar con el cliente los datos de contacto publicados que figuran en el PR, los horarios y la URL de Facebook. Confirmar si Facebook es página o perfil.
- Recibir fotos autorizadas del taller, sus trabajos y los repuestos. El reporte del catálogo indica el nombre de archivo esperado para cada foto.
- Validar las descripciones de los seis servicios y elegir el hero. Los servicios del export están agrupados en SERVICIOS-DETECTADOS.md.
- Decidir si se mostrará el precio minorista. El catálogo de la web actualmente usa cotización por WhatsApp.
- Revisar las observaciones de calidad del catálogo en el sistema de origen.
- Confirmar acceso administrativo de Vercel y configuración de previews. Configurar Turnstile y Supabase si se habilita almacenamiento. Revisar retención, derechos, privacidad y Libro de Reclamaciones.
- Fase 2. Confirmar proveedor y credenciales de comprobantes SUNAT y método de envío de órdenes de trabajo.

- Recibir la imagen final del auto para la portada interactiva. La especificación y las coordenadas están en AUTO-HERO.md.
- Confirmar con el taller los textos breves de cada parada, en especial el alcance de grúa, planchado y tornería.
- Verificar el recorrido en Safari de un iPhone físico.

## Activación de Supabase

- Crear el proyecto dedicado a Sefting y aplicar las migraciones por orden.
- Copiar a Vercel la URL y la clave anónima del proyecto correspondiente, para preview y producción. Mantener la clave de servicio en el importador y habilitarla en Vercel solo para registro de citas si corresponde.
- Ejecutar el importador en simulación, revisar el reporte de las 20 filas de Stock sin producto asociado y confirmar la carga. El procedimiento está en SUPABASE.md.

## Sistema administrativo

- Fase 1. Confirmar buzón de la administradora, SMTP y redirecciones de Supabase Auth en el entorno de pruebas.
- Configurar un entorno Auth de pruebas para verificar la entrega de correo y el enrolamiento TOTP con usuarios desechables.
- Aplicar migraciones y crear la primera cuenta en producción solo tras aprobar la salida.
- Validar permisos operativos reales, plantillas de documentos, recordatorios, fecha de corte y conciliación. El avance está en PLAN_ERP.md y los planes de trabajo en pt/README.md.

- Completar fotos y firmas de actas en Storage privado, ítems de trabajo y repuestos, garantías por ítem, importación histórica de mantenimientos y envío de recordatorios fuera del panel. La garantía actual es por orden.
- Validar las plantillas finales, el envío autenticado por correo y los correlativos del sistema anterior antes de generar documentos definitivos.
- Ejecutar en un entorno de pruebas la conciliación del flujo completo hasta venta, kardex y caja cuando se habilite la fase 3.

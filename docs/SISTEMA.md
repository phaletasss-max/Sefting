# Sistema interno de Sefting

## Preparación en desarrollo

Usa un proyecto de pruebas o Supabase local. Aplica las migraciones del repositorio en orden. Configura la URL y las claves en un archivo local ignorado, con `SISTEMA_ORIGIN` igual al origen de Next.js. Las pruebas locales usan una base separada.

Ejecuta `npm run admin:crear` en una terminal privada. Para preparar la cuenta solicitada, define `SEFTING_ADMIN_EMAIL` y `SEFTING_ADMIN_NOMBRE` con el correo y el nombre de la administradora. Un destino remoto exige `--confirmar-destino`. `--rotar` restablece una cuenta administrativa existente. Guarda la contraseña temporal directamente en un gestor seguro. La cuenta pide cambiarla y enlazar TOTP al entrar.

En Supabase Auth, desactiva los registros abiertos y configura la longitud mínima del proveedor en 14 caracteres. Activa su control de contraseñas filtradas si el plan lo permite. La acción de Sefting consulta por prefijo hash a Pwned Passwords y no acepta cambios si el servicio no responde. Configura SMTP y añade el origen a la lista de redirecciones autorizadas. Usa plantillas de recuperación e invitación con `{{ .RedirectTo }}?token_hash={{ .TokenHash }}&type=recovery` y `type=invite`, respectivamente.

`npm test` aplica las migraciones en PostgreSQL embebido y simula los roles de Supabase para verificar sus permisos. El login, la entrega de correo y el enrolamiento TOTP completos requieren un entorno Auth de pruebas y credenciales desechables.

## Dominio administrativo

El despliegue actual de Sefting está destinado al sistema interno. El modo predeterminado abre `/sistema` desde la raíz, rechaza las rutas públicas y excluye el dominio administrativo de indexación. El modo `SEFTING_MODO_SITIO=landing` se reserva para un futuro despliegue en el dominio público y deja el sistema fuera de esa superficie.

Antes de publicar el panel en `sefting.vercel.app`, aplica las migraciones administrativas aprobadas a su proyecto Supabase, configura `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` y `SISTEMA_ORIGIN` para Production, y crea y verifica la primera cuenta. Prueba el acceso, el cambio de contraseña y TOTP en un entorno aprobado antes de reemplazar el sitio en vivo.

## Estado en producción

El panel ya está desplegado en sefting.vercel.app y el formulario está conectado al proyecto Supabase de Sefting. Las migraciones administrativas ya están aplicadas y sus nombres locales coinciden con el historial del proyecto. El acceso inicial requiere una cuenta creada en Supabase Auth, su perfil administrativo y el flujo de cambio de contraseña y TOTP.

## Verificación y módulos de consulta

El primer enrolamiento de TOTP muestra un QR de Supabase y permite descargarlo. La clave manual se conserva para quien configura el acceso desde el mismo teléfono. El archivo contiene la clave de autenticación y se debe borrar tras usarlo. El sistema valida el código de seis dígitos antes de habilitar el panel.

El menú enlaza Clientes, Servicios, Repuestos e insumos, Existencias y Reporte del taller. Las pantallas de consulta usan los permisos de sesión. Existencias requiere la migración de su RPC y datos de inventario cargados. Los módulos de caja, compras, cuentas por pagar y promociones siguen fuera del menú operativo mientras se implementan.

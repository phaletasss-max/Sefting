# PT-11 · Configuración

|           |                                      |
| --------- | ------------------------------------ |
| Estado    | 🟨 en curso                          |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona      | Zona 6 · Administración y plataforma |
| Partes    | 6                                    |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: configuración, permisos, reportes y exportaciones, y operación del sistema.

Código actual de la zona:

- Base: `20261202040628_0_sistema_acceso.sql` (`perfiles`, roles, `auditoria`, `sedes`), `empresa` (en `20261201005120_catalogo_empresa.sql`), `20261203001300_diagnostico_erp.sql`, `20261203001600_dashboard_erp.sql`, `20261203002100_dashboard_anio.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/seguridad/`, `diagnostico/`, `dashboard/` (con `exportar/`), `reportes/`.
- Lógica: `src/lib/sistema/auth.ts` (`requireAccess`), `menu.ts`, `xlsx.ts`, `dashboard.ts`, `regimenes.ts`.
- Tests: `scripts/sistema-acceso.test.ts`, `diagnostico-erp.test.ts`, `dashboard-erp.test.ts`, `dashboard-anio.test.ts`.

## Partes

### PT-11.1 ✅ Datos de la empresa y logo

- **Base:** edición de `empresa` (razón social, nombre comercial, RUC, dirección, teléfonos, cuenta bancaria para cotizaciones) solo por admin; logo en Storage.
- **Interfaz:** `configuracion/empresa`; todos los PDF toman el logo y los datos de aquí (`documentos-venta/logo.ts`, `actas-pdf.ts`).
- **Test:** un vendedor no puede editar la empresa.
- **Depende de:** —
- **Hecho cuando:** cambiar el logo se refleja en todos los PDF sin tocar código.
- **Hecho:** migración `20261207050000_configuracion_empresa` (`empresa_erp`, `actualizar_empresa_erp`, `registrar_logo_empresa_erp`, `retirar_logo_empresa_erp`, tabla `empresa_logos` con historial y vista `empresa_logo_publico`); pantalla `configuracion/empresa`; `prepararLogo({}, …)` toma el logo cargado sin cambiar ninguna ruta de PDF y vuelve al archivo `public/media/logo-sefting.webp` si no hay logo o la base no responde. El logo se guarda en la base (PNG ≤ 1 MB) y no en Storage para no depender de buckets ni claves. Test: `scripts/configuracion-empresa.test.ts`.

### PT-11.2 🟨 Sedes, almacenes y bahías

- **Interfaz:** pantallas de sedes, almacenes (de PT-02.2) y bahías (de PT-21.3).
- **Depende de:** PT-02.2, PT-21.3
- **Hecho cuando:** se crean sin SQL.
- **Candidato:** RPC de sedes y bahías, permisos admin, bloqueo de ubicaciones en uso, formulario y acceso a almacenes existentes. Pendientes CI y recorrido autenticado; no cerrar todavía.

### PT-11.3 ✅ Series y parámetros

- **Base:** series de comprobantes (`series_cpe_erp`), IGV, vigencia de cotizaciones, tope de descuento, método de costeo (fijo una vez elegido) y formas de pago activas.
- **Depende de:** PT-11.1
- **Hecho cuando:** se cambia la vigencia por defecto y las cotizaciones nuevas la usan.
- **Hecho:** migración `20261207050100_parametros_erp` (tabla `parametros_erp` de una fila con auditoría; `parametros_erp`, `actualizar_parametros_erp`, `fijar_metodo_costeo_erp` —una sola vez— y `registrar_serie_cpe_erp` —el correlativo nunca retrocede—; ayudas `privado.vigencia_cotizacion_dias()` y `privado.medio_pago_activo()`); pantalla `configuracion/parametros`. La cotización nueva propone la vigencia guardada y la emisión usa las series guardadas antes que `CPE_SERIE_*`. Pendiente fuera de esta parte: el IGV queda fijo en 18 % (hacerlo variable es decisión del negocio y del contador); las formas de pago activas y el tope de descuento quedan guardados para que caja/cobros (PT-10, PT-28) y descuentos (PT-29) los apliquen con `privado.medio_pago_activo()` y `descuento_maximo_porcentaje`; `crear_borrador_cotizacion_erp` aún usa 7 días si recibe la vigencia vacía (la app siempre la envía). Test: `scripts/parametros-erp.test.ts`.

### PT-11.4 ✅ Catálogos editables

- **Interfaz:** catálogo de servicios con precio y tiempo estándar; plantillas de checklist (revisión de las actas, control de calidad); categorías de productos.
- **Depende de:** PT-11.1
- **Hecho cuando:** agregar un punto a la revisión del acta no requiere programar.
- **Hecho:** migración `20261207050200_catalogos_editables` (tabla `checklist_puntos` con los 13 puntos base del acta y la plantilla de control de calidad para PT-23; `guardar_punto_checklist_erp`; `privado.revision_acta` exige los puntos activos y guarda en el acta el nombre de los agregados; `productos.tiempo_estandar_min` con `guardar_servicio_catalogo_erp` y `servicios_catalogo_erp`; tabla `categorias_producto` con `guardar_categoria_producto_erp` —renombrar corrige los artículos— y `categorias_producto_erp`). Pantalla `configuracion/catalogos`; el formulario y los PDF de las actas muestran los puntos agregados. Pendiente: el formulario de productos aún escribe la categoría como texto libre (el maestro de inventario, PT-02, puede ofrecer la lista de `categorias_producto`). Test: `scripts/catalogos-editables.test.ts`.

### PT-11.5 🟨 Usuarios, contraseñas y verificación en dos pasos sin correo

- **Base:** pedido del negocio (2026-12-08): crear usuarios, cambiar contraseñas y configurar Google Authenticator desde el sistema, sin enviar correos. El correo de Supabase sin servidor SMTP propio solo llega a los miembros del equipo del proyecto, así que la invitación no sirve para cualquier trabajador.
- **Interfaz:** en Seguridad, «Crear usuario» con contraseña temporal (la invitación por correo queda como opción secundaria), y por cada usuario «Contraseña temporal» y «Quitar verificación en dos pasos». «Mi cuenta» (desde el nombre, arriba a la derecha): datos, cambiar contraseña y activar la verificación con los pasos para Google Authenticator.
- **Depende de:** —
- **Hecho cuando:** un usuario creado sin correo entra con su contraseña temporal, elige la suya y activa su verificación; olvidar la contraseña o perder el celular se resuelve sin correo.
- **Hecho:** migración `20261207103900_cuentas_y_verificacion` (`registrar_accion_cuenta_erp`: solo admin y nunca sobre su propia cuenta; exige cambiar la contraseña temporal y deja la acción en la auditoría; `privado.rol_sistema()` exige el código a quien activó la verificación, como al administrador). Acciones `seguridad/cuentas-actions.ts` con la clave de servicio (`createUser`, `updateUserById`, `mfa.deleteFactor`); la contraseña temporal (`src/lib/sistema/cuentas.ts`, 19 caracteres sin letras ambiguas) se muestra una vez y no se guarda. `requireAccess` pide el código según `src/lib/sistema/verificacion.ts`. Test `scripts/cuentas-verificacion.test.ts`; paquete `aplicar-produccion-cuentas-verificacion.sql`. Falta la revisión manual en un proyecto de pruebas de Supabase (crear cuenta, primer ingreso, activar y quitar la verificación).

### PT-11.6 🟨 Facturación electrónica y puesta en marcha en Configuración

- **Base:** pedido del negocio (2026-12-08): que la configuración de la facturación tenga la conexión con SUNAT e instrucciones para generar y cargar los tokens. El token sigue en las variables del servidor (Vercel), nunca en la base ni en el código.
- **Interfaz:** Configuración muestra la «Puesta en marcha, en este orden» (empresa, series, catálogos, usuarios, facturación electrónica y verificación en dos pasos) y las tarjetas de Facturación electrónica, Usuarios y permisos y Mi cuenta. «Configuración → Facturación electrónica (SUNAT)» reúne el estado, «Probar conexión» y los pasos (contador, ruta y token del proveedor, variables en Vercel, prueba, producción y aviso de detracción). «Facturación → Conexión SUNAT» queda para los comprobantes por consultar.
- **Depende de:** —
- **Hecho cuando:** un administrador configura el proveedor siguiendo la pantalla y «Probar conexión» confirma la ruta y el token.
- **Hecho:** página `configuracion/facturacion` con `probarConexionSunat` (consulta de solo lectura del comprobante 1 de la serie de boletas; no emite) y `src/lib/sistema/cpe/prueba-conexion.ts`, que dice si revisar la URL, el token, la cuenta o el proveedor sin mostrar el token; una URL que responde sin el formato del proveedor (`errors` o `codigo`) no cuenta como conexión correcta. Estado compartido en `src/components/sistema/estado-conexion-sunat.tsx`, con las series de Parámetros. Test `scripts/conexion-sunat.test.ts` con transporte simulado. Sin migración. Falta probarlo con el ambiente demo de un proveedor real (PT-14.1).

### PT-11.7 🟨 Cuentas por invitación y administrador principal

- **Base:** pedido del negocio (2026-12-19): el administrador principal crea un enlace de un solo uso (`sefting.vercel.app/<código>`) y la persona crea su cuenta con Gmail, nombre, apellido, teléfono y contraseña, con o sin Google Authenticator.
- **Interfaz:** «Configuración → Crear cuenta y accesos» (`configuracion/cuentas`): crear y anular enlaces, buscar y filtrar cuentas, rol, sede, descuento, activar o desactivar, exigir Google Authenticator, contraseña temporal y reinicio del código. El acceso ofrece «Ingresar» o «Crear cuenta» (`/sistema/registro`), que solo funciona con un código vigente. Reemplaza la invitación por correo; Seguridad queda para la auditoría.
- **Depende de:** PT-11.5
- **Hecho cuando:** una persona crea su cuenta con el enlace, el enlace no sirve otra vez y nadie más que el principal cambia accesos.
- **Hecho:** migración `20261220100000_cuentas_por_invitacion`. `perfiles.es_raiz` marca un único administrador principal (el primer administrador registrado); solo él escribe en `perfiles` y en `invitaciones_cuenta_erp`, y nadie puede desactivarlo ni cambiarle el rol. De la invitación solo se guarda la huella SHA-256; el uso bloquea la fila, así que dos registros simultáneos no pueden gastar el mismo enlace. `perfiles.exige_2fa` obliga a la verificación por cuenta; para el rol administrador siempre es obligatoria. Test `scripts/cuentas-invitacion.test.ts`; recorrido completo en la demostración local. La página prueba la clave de servicio y, si está mal pegada, lo explica en vez de crear enlaces que no servirían. Falta la prueba con Supabase Auth real tras publicar.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-11-configuracion-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

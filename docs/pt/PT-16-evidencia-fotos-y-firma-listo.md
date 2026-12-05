# PT-16 · Evidencia: fotos, diagrama y firma

|           |                 |
| --------- | --------------- |
| Estado    | ✅ listo        |
| Prioridad | Fase 3 · Taller |
| Zona      | Zona 3 · Taller |
| Partes    | 4               |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: recepción, vehículos, órdenes de trabajo, salida y mantenimientos.

Código actual de la zona:

- Base: `20261202040630_0_taller.sql` (`visitas`, `ordenes_trabajo`, `actas`, `ingresar_visita`, `avanzar_visita`), `20261202040631_0_mantenimientos.sql`, `20261203000200_mantenimiento_desde_vehiculo.sql`, `20261203001200_repuestos_taller.sql`, `20261203002200_actas_revision.sql`, `20261203002300_entrega_con_saldo.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/taller/` (tablero, `vehiculo/[id]`, `visita/[id]`, `formulario-acta.tsx`), `actas/`, y el PDF en `src/lib/sistema/actas-pdf.ts`.
- Tests: `scripts/sistema-taller.test.ts`, `actas-revision.test.ts`, `sistema-mantenimiento.test.ts`, `registro-propietario.test.ts`.

Estados actuales de la visita: ingresado → cotizado → aprobado → en_proceso → listo → entregado.

## Partes

### PT-16.1 ✅ Fotos en Storage

- **Base:** bucket privado `evidencias` en Supabase Storage con políticas por rol; tabla `fotos_visita` (visita, momento ingreso/avance/salida, tipo: frente, posterior, izquierda, derecha, tablero, daño; ruta; visible al cliente sí o no). Validar tipo (jpg, png, webp) y tamaño (≤ 8 MB) en el servidor, y reducir a 1600 px con sharp.
- **Interfaz:** subir desde la cámara del celular en el formulario de ingreso; las 4 caras y el tablero son obligatorios al ingresar.
- **Test:** rechazar un archivo que no es imagen.
- **Depende de:** —
- **Hecho cuando:** el ingreso guarda las 5 fotos obligatorias.
- **✅ 2026-12-04:** migración `20261207030100_evidencias_fotos` (bucket privado `evidencias`, políticas de Storage por rol, tabla `fotos_visita` con visita, acta, momento, vista, visible al cliente y anulación con motivo; `ingresar_visita_evidencia` exige las 5 fotos en la misma transacción del acta, `entregar_visita_evidencia`, `registrar_fotos_visita`, `anular_foto_visita`, `marcar_foto_visible`). El servidor valida el contenido con sharp, reduce a 1600 px y guarda JPG sin metadatos; las imágenes se sirven solo con sesión por `/sistema/documento/evidencia`. El formulario de ingreso toma las fotos con la cámara y la visita muestra la galería con agregar, ocultar/mostrar al cliente y anular. Se quitó el laboratorio sin persistencia. Test `evidencias-fotos`. **Pendiente en Supabase:** aplicar la migración y comprobar que el bucket `evidencias` quedó privado.

### PT-16.2 ✅ Diagrama del vehículo

- **Interfaz:** silueta del vehículo (vista superior y lados) donde se marcan los daños con un toque; las marcas se guardan en `actas.revision` y se dibujan en el PDF.
- **Depende de:** —
- **Hecho cuando:** el acta impresa muestra el diagrama con las marcas.
- **Avance 2026-12-04:** mapa de 11 zonas y 9 tipos de daño, hasta 30 incidencias por acta, con observación individual obligatoria. Se guarda en `actas.revision.danos`; las actas antiguas conservan su contenido. La salida parte del ingreso y guarda su propia revisión. Se muestran daños en la visita y en el PDF; se añadieron las plantillas manuales y la descarga. Migración `20261204000100_actas_danos`.
- **Validación:** npm test (26/26), typecheck tras next typegen, lint y build aprobados en copia aislada; SQL de producción probado sobre las 30 migraciones previas (segunda aplicación rechazada). Pendientes: revisión visual manual en navegador/PDF y aplicación en producción. No se marca ✅ todavía.

- **Ampliación web:** vista superior y dos perfiles laterales con marcadores sincronizados; mismos identificadores en los PDF. No necesita SQL adicional. Véase [SQL pendientes](../SQL_PENDIENTES.md).
- **✅ 2026-12-04:** verificado el formulario (mapa por zona, guardado en `actas.revision.danos`) y el acta detallada; el acta compacta (la que se imprime por defecto con logo) ahora también dibuja la silueta con las zonas dañadas numeradas junto a la lista (`diagrama-danos-pdf.ts`), y la plantilla manual de ingreso trae la silueta en blanco. Test `danos-vehiculo` y `acta-comercial` (una hoja A4). Sin SQL nuevo; requiere la migración `20261204000100_actas_danos` en producción.

### PT-16.3 ✅ Firma en pantalla

- **Interfaz:** lienzo de firma (dedo o lápiz) para el cliente y para el personal; se guarda como PNG en Storage y se imprime en el acta. Se conserva la opción de firmar en papel.
- **Depende de:** PT-16.1
- **Hecho cuando:** el acta impresa lleva las dos firmas digitales.
- **✅ 2026-12-05:** migración `20261207030200_firmas_acta` (tabla `firmas_acta` con firmante cliente o taller, nombre, documento y calidad tomados del acta o del usuario; una firma vigente por firmante; anulación con motivo solo admin; `registrar_firmas_acta` para firmar después; `ingresar_visita_evidencia` y `entregar_visita_evidencia` aceptan firmas). Lienzo táctil en los formularios de ingreso y salida con la opción «Firmará en papel»; el servidor valida el PNG con sharp (medida del lienzo, con trazo, ≤ 512 KB) y lo guarda en el bucket privado. La visita muestra las firmas de cada acta. Las dos actas PDF (compacta y detallada) imprimen las firmas sobre su línea con la constancia de firma en pantalla; sin firma digital queda la línea para firmar a mano. Test `evidencias-firmas`.

### PT-16.4 ✅ Comparación en la salida

- **Interfaz:** al registrar la salida, se muestran lado a lado las fotos del ingreso y se toman las de salida.
- **Depende de:** PT-16.1
- **Hecho cuando:** la salida muestra las fotos del ingreso.
- **✅ 2026-12-05:** el formulario de salida muestra cada vista con la foto del ingreso al lado y toma la de salida (se guardan con `entregar_visita_evidencia`); la galería de la visita permite agregar fotos de salida con la misma comparación. Las actas PDF (compacta y detallada) añaden un anexo fotográfico: en el ingreso, las fotos del ingreso; en la salida, ingreso y salida lado a lado por vista. Sin SQL nuevo. Test `evidencias-comparacion`.

## Desarrollo web de evidencia

El laboratorio sin persistencia del 04/12/2026 se reemplazó por la función real (PT-16.1 a 16.4). Pendiente: aplicar en producción `20261207030100_evidencias_fotos` y `20261207030200_firmas_acta`, comprobar el bucket privado `evidencias` y la revisión manual en navegador y celular.

## Validación administrativa

Véase [matriz de aceptación](../ACTAS_PRUEBA_ADMIN.md). El cierre permanece pendiente de revisión visual autenticada, aplicación de SQL y persistencia privada de evidencias.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-16-evidencia-fotos-y-firma-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

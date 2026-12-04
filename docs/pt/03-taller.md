# Zona 3 · Taller

Módulos: recepción, vehículos, órdenes de trabajo, salida y mantenimientos.

Código actual de la zona:

- Base: `20261202040630_0_taller.sql` (`visitas`, `ordenes_trabajo`, `actas`, `ingresar_visita`, `avanzar_visita`), `20261202040631_0_mantenimientos.sql`, `20261203000200_mantenimiento_desde_vehiculo.sql`, `20261203001200_repuestos_taller.sql`, `20261203002200_actas_revision.sql`, `20261203002300_entrega_con_saldo.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/taller/` (tablero, `vehiculo/[id]`, `visita/[id]`, `formulario-acta.tsx`), `actas/`, y el PDF en `src/lib/sistema/actas-pdf.ts`.
- Tests: `scripts/sistema-taller.test.ts`, `actas-revision.test.ts`, `sistema-mantenimiento.test.ts`, `registro-propietario.test.ts`.

Estados actuales de la visita: ingresado → cotizado → aprobado → en_proceso → listo → entregado.

---

## Hecho

### PT-20.1 ✅ Actas con revisión, firmante y conformidad (2026-12-04)

Acta de ingreso con revisión de 13 puntos, combustible, objetos, llaves y quién entrega. Acta de salida y conformidad con trabajos y productos, conformidad y firmas de ambas partes, en PDF A4. Migración `20261203002200`.

### PT-20.2 ✅ Entrega con saldo resuelto (2026-12-04)

Un trabajo cobrable solo se entrega con la venta pagada o con autorización del administrador. Migración `20261203002300`.

---

## PT-21 · Orden de trabajo completa

### PT-21.1 ⬜ Número de OT desde el ingreso

- **Base:** la OT nace con el ingreso (no al aprobar) con número correlativo `OT-000001` (secuencia propia); las visitas existentes reciben número en orden de fecha. La OT guarda motivo de ingreso y problemas que reporta el cliente.
- **Interfaz:** el número se ve en la visita, el tablero, las actas y los PDF.
- **Test:** `sistema-taller`: dos ingresos tienen números consecutivos.
- **Depende de:** —
- **Hecho cuando:** toda visita tiene su número de OT.

### PT-21.2 ⬜ Estados completos

- **Base:** estados Pendiente, En diagnóstico, Esperando aprobación, Esperando repuestos, En reparación, Control de calidad, Terminado, Entregado y Cancelado, con sus transiciones válidas y el rol que puede hacer cada una. Mapear los estados actuales (ingresado → Pendiente, cotizado → Esperando aprobación, aprobado/en_proceso → En reparación, listo → Terminado). Cancelado libera reservas y exige motivo.
- **Test:** matriz de transiciones válidas e inválidas por rol.
- **Depende de:** PT-21.1
- **Hecho cuando:** el tablero muestra las columnas de los 9 estados.

### PT-21.3 ⬜ Bahía, fecha prometida y varios mecánicos

- **Base:** `bahias` (patio, bahía 1, bahía 2, elevador, lavado; editable en PT-11), `ubicacion` y `fecha_prometida` en la OT, y `ot_mecanicos` (varios por OT, uno responsable).
- **Interfaz:** asignación en la visita; tablero filtrable por bahía; alerta de OT vencidas (fecha prometida pasada).
- **Depende de:** PT-21.2
- **Hecho cuando:** el tablero muestra qué vehículo está en cada bahía.

### PT-21.4 ⬜ Línea de tiempo

- **Base:** `ot_eventos` (cambio de estado, asignación, cotización, cobro, nota) con usuario y hora, escrito por las funciones existentes.
- **Interfaz:** línea de tiempo en la visita.
- **Depende de:** PT-21.2
- **Hecho cuando:** cada cambio de la OT aparece en su línea de tiempo.

---

## PT-22 · Tareas y productividad

### PT-22.1 ⬜ Tareas con tiempo estándar

- **Base:** `ot_tareas` (descripción, servicio del catálogo, mecánico, tiempo estándar en minutos, estado). El catálogo de servicios guarda su tiempo estándar.
- **Depende de:** PT-21.3
- **Hecho cuando:** una OT tiene tareas con tiempo estimado.

### PT-22.2 ⬜ Cronómetro por mecánico

- **Base:** `ot_tiempos` (tarea, mecánico, inicio, fin); un mecánico tiene a lo sumo un cronómetro activo; pausar cierra el tramo.
- **Interfaz:** botones iniciar, pausar y terminar en la vista del mecánico (`taller/`), pensados para celular.
- **Test:** un segundo inicio con uno activo se rechaza.
- **Depende de:** PT-22.1
- **Hecho cuando:** el mecánico registra el tiempo de una tarea desde el celular.

### PT-22.3 ⬜ Reporte de productividad

- **Base y pantalla:** horas reales contra estimadas por mecánico, por mes y por servicio; costo de mano de obra si se configura un costo por hora (alimenta la utilidad de PT-07).
- **Depende de:** PT-22.2
- **Hecho cuando:** el reporte muestra la eficiencia de cada mecánico en el mes.

---

## PT-23 · Control de calidad y repuestos reemplazados

### PT-23.1 ⬜ Checklist de calidad

- **Base:** plantilla editable de puntos de control (en PT-11); una OT no pasa a Terminado sin el checklist completo y firmado por quien controla.
- **Depende de:** PT-21.2
- **Hecho cuando:** pasar a Terminado sin checklist se rechaza.

### PT-23.2 ⬜ Piezas retiradas

- **Base:** `ot_piezas_retiradas` (descripción, cantidad, si el cliente se las lleva).
- **Interfaz:** registro en la OT; el acta de salida (`actas-pdf.ts`) las lista.
- **Depende de:** PT-21.1
- **Hecho cuando:** el acta de salida muestra las piezas retiradas.

---

## PT-16 · Evidencia en recepción y salida

### PT-16.1 ⬜ Fotos en Storage

- **Base:** bucket privado `evidencias` en Supabase Storage con políticas por rol; tabla `fotos_visita` (visita, momento ingreso/avance/salida, tipo: frente, posterior, izquierda, derecha, tablero, daño; ruta; visible al cliente sí o no). Validar tipo (jpg, png, webp) y tamaño (≤ 8 MB) en el servidor, y reducir a 1600 px con sharp.
- **Interfaz:** subir desde la cámara del celular en el formulario de ingreso; las 4 caras y el tablero son obligatorios al ingresar.
- **Test:** rechazar un archivo que no es imagen.
- **Depende de:** —
- **Hecho cuando:** el ingreso guarda las 5 fotos obligatorias.

### PT-16.2 ⬜ Diagrama del vehículo

- **Interfaz:** silueta del vehículo (vista superior y lados) donde se marcan los daños con un toque; las marcas se guardan en `actas.revision` y se dibujan en el PDF.
- **Depende de:** —
- **Hecho cuando:** el acta impresa muestra el diagrama con las marcas.

### PT-16.3 ⬜ Firma en pantalla

- **Interfaz:** lienzo de firma (dedo o lápiz) para el cliente y para el personal; se guarda como PNG en Storage y se imprime en el acta. Se conserva la opción de firmar en papel.
- **Depende de:** PT-16.1
- **Hecho cuando:** el acta impresa lleva las dos firmas digitales.

### PT-16.4 ⬜ Comparación en la salida

- **Interfaz:** al registrar la salida, se muestran lado a lado las fotos del ingreso y se toman las de salida.
- **Depende de:** PT-16.1
- **Hecho cuando:** la salida muestra las fotos del ingreso.

---

## PT-27 (parte vehículo) · Ficha técnica

### PT-27.3 ⬜ Datos técnicos

- **Base:** en `vehiculos`: `version`, `motor`, `combustible`, `transmision`.
- **Interfaz:** en el registro y la ficha del vehículo.
- **Depende de:** —
- **Hecho cuando:** se editan desde la ficha.

### PT-27.4 ⬜ Varios propietarios

- **Base:** `propietarios_vehiculo` (vehículo, cliente, desde, hasta, principal); el `cliente_id` actual pasa a ser el principal.
- **Test:** `registro-propietario`: cambio de propietario conserva el historial del vehículo.
- **Depende de:** —
- **Hecho cuando:** un vehículo de flota muestra a la empresa y al conductor.

### PT-27.5 ⬜ SOAT y revisión técnica

- **Base:** vencimiento de SOAT y de revisión técnica en el vehículo; alertas a 30 días junto a los mantenimientos.
- **Depende de:** PT-27.3
- **Hecho cuando:** el tablero avisa de un SOAT por vencer.

---

## PT-17 · Recordatorios de mantenimiento

### PT-17.1 ⬜ Programar al entregar

- **Base:** al registrar la salida, proponer el siguiente mantenimiento por fecha o kilometraje según el servicio (cambio de aceite a 5 000 km, etc.).
- **Depende de:** —
- **Hecho cuando:** la entrega deja programado el siguiente mantenimiento.

### PT-17.2 ⬜ Aviso al cliente

- **Base:** lista diaria de mantenimientos por avisar; el envío usa las plantillas de PT-26.
- **Depende de:** PT-26.1
- **Hecho cuando:** el cliente recibe el recordatorio y queda registrado.

---

## PT-30 · App del mecánico

### PT-30.1 ⬜ Instalable (PWA)

- **Base:** `manifest.webmanifest`, íconos, service worker con caché de la vista del mecánico.
- **Depende de:** PT-22.2
- **Hecho cuando:** se instala en Android y abre sus OT.

### PT-30.2 ⬜ Sin conexión

- **Interfaz:** cola local (IndexedDB) para avances, tiempos y fotos; se sincroniza al volver la señal y avisa de conflictos.
- **Depende de:** PT-30.1, PT-16.1
- **Hecho cuando:** un avance registrado sin señal aparece al reconectarse.

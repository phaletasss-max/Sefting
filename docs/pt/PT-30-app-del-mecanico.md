# PT-30 · App del mecánico

| | |
|---|---|
| Estado | 🟨 en curso |
| Prioridad | Fase 5 · Administración y plataforma |
| Zona | Zona 3 · Taller |
| Partes | 2 |

Índice de todos los PT y orden de trabajo: [README.md](README.md) · Estándar: [ESTANDAR_ERP.md](../ESTANDAR_ERP.md) · Reglas del repositorio: [AGENTS.md](../../AGENTS.md)

## Contexto en el código

Módulos: recepción, vehículos, órdenes de trabajo, salida y mantenimientos.

Código actual de la zona:

- Base: `20261202040630_0_taller.sql` (`visitas`, `ordenes_trabajo`, `actas`, `ingresar_visita`, `avanzar_visita`), `20261202040631_0_mantenimientos.sql`, `20261203000200_mantenimiento_desde_vehiculo.sql`, `20261203001200_repuestos_taller.sql`, `20261203002200_actas_revision.sql`, `20261203002300_entrega_con_saldo.sql`.
- Pantallas: `src/app/(sistema)/sistema/(panel)/taller/` (tablero, `vehiculo/[id]`, `visita/[id]`, `formulario-acta.tsx`), `actas/`, y el PDF en `src/lib/sistema/actas-pdf.ts`.
- Tests: `scripts/sistema-taller.test.ts`, `actas-revision.test.ts`, `sistema-mantenimiento.test.ts`, `registro-propietario.test.ts`.

Estados actuales de la visita: ingresado → cotizado → aprobado → en_proceso → listo → entregado.

## Partes

### PT-30.1 🟨 Instalable (PWA)

- **Base:** `manifest.webmanifest`, íconos, service worker con caché de la vista del mecánico.
- **Depende de:** PT-22.2
- **Hecho cuando:** se instala en Android y abre sus OT.
- **Avance 2026-12-07:** `public/sistema/manifest.webmanifest` (alcance `/sistema/`, inicio en `/sistema/taller`, modo standalone) con íconos 192, 512 y maskable generados por `scripts/iconos-pwa.mjs` desde el logo de `sefting-og.webp`; `public/sistema/sw.js` guarda los estáticos versionados de Next y la última copia de «Mis órdenes» (`/sistema/taller` sin filtros) para verla sin señal, con `public/sistema/sin-conexion.html` como respaldo. Nunca guarda otras páginas, acciones (POST) ni PDF. El panel enlaza el manifiesto y registra el service worker solo con sesión de mecánico (`app-mecanico.tsx`), muestra un aviso cuando no hay señal y, con otro rol, lo desinstala; la página de inicio de sesión borra las páginas guardadas (cerrar sesión o sesión vencida). Archivos verificados con `next start` (tipo `application/manifest+json`, CSP del panel); en el sitio público no existen. Test `app-mecanico`. Sin SQL. Pendiente instalarla en un Android real con una cuenta de mecánico.

### PT-30.2 🟨 Sin conexión

- **Interfaz:** cola local (IndexedDB) para avances, tiempos y fotos; se sincroniza al volver la señal y avisa de conflictos.
- **Depende de:** PT-30.1, PT-16.1
- **Hecho cuando:** un avance registrado sin señal aparece al reconectarse.
- **Avance 2026-12-07 (cronómetro y notas):** migración `20261207103600_operaciones_sin_conexion`: `sincronizar_operacion_erp` (solo mecánico) aplica iniciar, pausar, terminar y notas con la hora en que ocurrieron (hasta 48 horas atrás, nunca adelantada), una sola vez por id generado en el celular («repetida» si vuelve a llegar), con las reglas del cronómetro en línea; si la tarea se terminó o anuló, la orden cambió, el tiempo se cruza con otro o ya no está asignado, no aplica nada y responde «conflicto» con el motivo. Cada operación recibida queda en `privado.operaciones_sin_conexion`; la tarea terminada y la nota quedan en la línea de tiempo con «sin señal» y la hora. En el celular, `src/lib/sistema/cola-sin-conexion.ts` guarda la cola en IndexedDB por usuario; el cronómetro y la nota de «Mis órdenes» se guardan ahí sin señal (o si la red se cae al enviar) y la pantalla sigue contando; `SincronizarCola` muestra cuántos cambios esperan, los envía solos al volver la señal y lista los conflictos. Test `operaciones-sin-conexion`. Paquete `aplicar-produccion-operaciones-sin-conexion.sql`. **Fotos (migración `20261207103700_fotos_avance_mecanico`):** el mecánico puede subir fotos (no firmas) al bucket privado solo de vehículos de las órdenes en las que está asignado mientras la visita está aprobada, en proceso o lista, sin poder leer ni borrar el bucket; `registrar_fotos_avance_erp` las registra como «avance» una sola vez por operación, ocultas al cliente hasta que administración o ventas las marquen, y deja el evento en la línea de tiempo (con «sin señal» y la hora si corresponde). En «Mis órdenes», «Tomar foto de avance» reduce la foto en el celular y la guarda siempre en la cola; `SincronizarCola` la sube por el servidor (que la valida y quita metadatos) y luego la registra. Paquete `aplicar-produccion-fotos-avance-mecanico.sql`. **Falta:** la prueba en un Android real en modo avión.

## Al terminar este PT

Cuando todas sus partes estén ✅ (validadas con `npm test`, `npm run typecheck`, `npm run lint`, `npm run build` y su revisión manual), renombra este archivo a `PT-30-app-del-mecanico-listo.md` con `git mv`, cambia su estado a «✅ listo» y actualiza la tabla de [README.md](README.md).

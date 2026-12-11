# Montaje de Sefting ERP — rama candidata consolidada

## Fuentes y alcance

- Rama validada de referencia: `feat/pt-16-2-actas-danos`, commit `84243d46f6c45f2ee254e4b36b522e06d322cb90`.
- Reportes de inventario y mecánicos: `2bb4db3ee6b8d602b67d340e5af9ae55ca474f42`.
- Recepciones parciales, devoluciones a proveedores y conciliación: `11f531568dc3cff142121c8270c15ea5c334e539`.
- Esta rama reúne los archivos de las dos líneas de trabajo y ordena las dependencias SQL. Las ramas de origen se conservan.
- No es una versión de producción ni se declara validación de las nuevas migraciones.

## Preparar en una máquina de desarrollo

1. Clonar el repositorio y cambiar a `feat/erp-montaje-integrado`.
2. Usar Node.js según `package.json` y el lockfile existente; ejecutar `npm ci`.
3. Ejecutar `npm test`, `npm run typecheck`, `npm run lint`, `npm run build`. Conservar logs; resolver cualquier error antes de aplicar SQL.
4. Revisar la cadena de migraciones y paquetes en [SQL_PENDIENTES.md](SQL_PENDIENTES.md). Los paquetes y las migraciones individuales son alternativas, no ejecutar ambos para la misma versión.
5. Respaldar y comprobar restauración en un proyecto de pruebas. Ejecutar `supabase/diagnostico-migraciones.sql` antes y después de cada paquete. Conciliar historial remoto con migraciones, no duplicar cambios existentes.
6. Configurar variables de entorno de Vercel a partir de los nombres que usa el código, nunca copiar secretos a Git. Usar una base de pruebas para el preview. No promover a producción hasta verificar las pruebas funcionales y los permisos.

## Criterios de aceptación todavía pendientes

- CI de la rama integrada se reanudó; verificar el resultado del último commit antes de promover.
- Probar recepción parcial en administración y almacén, reintentos, stock y cierre.
- Confirmar con el contador el tratamiento de facturas parciales, devolución de compra al costo original frente a promedio ponderado, registro fiscal, saldo a favor y compensación.
- Probar reportes con reservas, devoluciones, tránsito y asignación múltiple de mecánicos; confirmar el criterio de responsable actual.
- Los módulos de PT pendientes siguen abiertos. No afirmar que el sistema completo está listo para producción.

## Promoción

Solo después de aprobar las verificaciones: aplicar SQL en el orden documentado al proyecto objetivo, comprobar diagnóstico, permisos RLS y datos, y desplegar el mismo commit probado. El responsable del proyecto realiza la promoción de Vercel y la aplicación de SQL.

- PT-09.2: la preparación de devoluciones de mostrador es una propuesta preliminar, no devolución operativa. El interruptor privado de ejecución queda deshabilitado por defecto; la preparación fiscal de NC parcial es offline. No activarlo sin aceptación de las reglas y pruebas del alcance.


## Matriz de salida actualizada

Usar [ACEPTACION_MONTAJE_ERP.md](ACEPTACION_MONTAJE_ERP.md) para consolidar evidencias, interruptores y bloqueos. La rama de montaje no equivale a producción; no aplicar SQL ni promover sin la aceptación exigida.

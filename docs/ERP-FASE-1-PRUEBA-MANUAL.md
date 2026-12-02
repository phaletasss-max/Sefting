# ERP Fase 1 — prueba manual y aceptación visual

**Estado:** guion preparado, no ejecutado. Punto 14 pendiente de confirmación del responsable. Rama `feat/erp-fase-1-catalogo-cotizaciones`; referencia técnica [CI 46934716414](https://github.com/phaletasss-max/Sefting/actions/runs/46934716414). No utilizar producción ni credenciales reales. Cada casilla se marca únicamente tras observar el resultado.

## 1. Preparación del entorno aislado

- Usar una copia de trabajo nueva de la rama, Node 22, Docker y Supabase CLI 3.5.0 (misma versión del workflow). Verificar que no hay proyecto enlazado ni variables remotas heredadas; no ejecutar `supabase link` ni comandos sin `--local` cuando corresponda.
- Instalar dependencias con `npm ci`. Inicializar solo en la copia de pruebas con `supabase init --force`. Si se generó config.jsonc, convertir a TOML con `supabase config convert --to toml --reason ci-or-deploy`. En `supabase/config.toml`, activar `enroll_enabled = true` y `verify_enabled = true` bajo `[auth.mfa.totp]`. Reproducir la preparación del workflow si el formato varía.
- Ejecutar `supabase start` y `supabase db reset --local` **solo después de confirmar que es una base local nueva y desechable**. Este último comando destruye los datos locales. No usar una copia con datos que se quieran conservar. No ejecutar el seed sobre el entorno ya utilizado por test:erp-api.
- Obtener URL y claves locales con `supabase status -o env` en terminal privada. Configurar en `.env.local` (excluido de Git) NEXT_PUBLIC_SUPABASE_URL con API_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY con ANON_KEY, SISTEMA_ORIGIN=http://localhost:3000. No activar el modo landing: omitir SEFTING_MODO_SITIO para usar el panel. No poner service role en variables públicas.
- Ejecutar `npm run dev` y abrir http://localhost:3000/sistema. Usar cinco perfiles de navegador separados, no pestañas que compartan cookies. Anotar fecha/hora, commit, navegador, tamaño de pantalla y cuenta utilizada. Mantener capturas y PDFs en carpeta privada fuera del repositorio.
- Si la prueba se hace desde un teléfono físico, usar un entorno de ensayo aislado accesible por HTTPS y cuentas ficticias creadas allí; no reutilizar el seed local ni exponer el puerto de Supabase a Internet. La emulación del navegador permite una primera revisión móvil local.

## 2. Seed reproducible (solo Supabase local vacío)

El siguiente bloque se copia y ejecuta desde la raíz del repositorio en una terminal Bash. Es un seed de documentación independiente, **no ejecutado al redactar la guía**. Reutiliza el contrato de importación y alta de cuentas de los tests verdes. No contiene credenciales reales. Rechaza destinos no locales, exige confirmación literal y exige tablas vacías antes de escribir. Genera contraseñas aleatorias que solo se muestran en la terminal. Si falla parcialmente, abandonar ese entorno de pruebas y recrearlo únicamente si es desechable; no reejecutar encima ni borrar datos para forzar el seed.

```bash
# Revisar antes de ejecutar. Solo copia local desechable.
(
set -euo pipefail
umask 077
envfile=$(mktemp)
trap 'rm -f "$envfile"' EXIT
supabase status -o env > "$envfile"
source "$envfile"
export ERP_TEST_SUPABASE_URL="$API_URL"
export ERP_TEST_SUPABASE_SERVICE_KEY="$SERVICE_ROLE_KEY"
read -r -p "Escriba DISPOSABLE_LOCAL para confirmar base nueva y desechable: " ERP_TEST_CONFIRM
[[ "$ERP_TEST_CONFIRM" == DISPOSABLE_LOCAL ]]
export ERP_TEST_CONFIRM
node --input-type=module <<'JS'
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {execFileSync} from "node:child_process";
import {createClient} from "@supabase/supabase-js";
const url=process.env.ERP_TEST_SUPABASE_URL;
const key=process.env.ERP_TEST_SUPABASE_SERVICE_KEY;
assert.ok(url && key && process.env.ERP_TEST_CONFIRM==="DISPOSABLE_LOCAL");
const u=new URL(url);
assert.ok(u.protocol==="http:" && ["localhost","127.0.0.1","[::1]"].includes(u.hostname) && !u.username && !u.password,"Solo API HTTP local desechable");
const c=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const ok=(r,label)=>{if(r.error)throw new Error(label+": "+r.error.message);return r.data;};
// Las tablas ERP no conceden lectura general a service_role. El
// preflight usa exclusivamente el contenedor PostgreSQL local, en lectura.
const db=execFileSync("docker",["ps","--filter","name=^/supabase_db_","--format","{{.Names}}"],{encoding:"utf8"}).trim();
assert.match(db,/^supabase_db_[A-Za-z0-9_-]+$/,"Debe existir exactamente un contenedor Supabase local");
const state=execFileSync("docker",["exec","-i",db,"psql","-X","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-At"],{
 input:"select case when not exists(select 1 from auth.users) and not exists(select 1 from public.perfiles) and not exists(select 1 from public.productos) and not exists(select 1 from public.existencias) and not exists(select 1 from public.movimientos_kardex) and not exists(select 1 from public.clientes) and not exists(select 1 from public.vehiculos) and not exists(select 1 from public.visitas) and not exists(select 1 from public.cotizaciones) and not exists(select 1 from public.ordenes_trabajo) and not exists(select 1 from public.actas) and exists(select 1 from public.configuracion_erp where clave='principal' and not apertura_legacy_cerrada) then 'EMPTY' else 'NOT_EMPTY' end;\n",
 encoding:"utf8"
}).trim();
assert.equal(state,"EMPTY","Base no vacía o apertura ya cerrada");
const empresa={legacy_id:"config-empresa",nombre:"Empresa DEMO NO REAL",nombre_comercial:"Sefting DEMO",ruc:"20000000000",direccion:"Calle ficticia 100",ciudad:"Arequipa",telefono:"900000000",whatsapp:"51900000000",email:"demo@example.test",rubro:"Taller",eslogan:"Prueba sin valor comercial"};
const base={marca:"DEMO",descripcion:"Solo datos sintéticos",unidad:"UND",activo:true,proveedor_legacy_id:null};
const productos=[
 {...base,legacy_id:"manual-filtro",slug:"manual-filtro",nombre:"Filtro DEMO",categoria:"Repuestos DEMO",tipo:"almacenable",costo:12,precio_minorista:50},
 {...base,legacy_id:"manual-aceite",slug:"manual-aceite",nombre:"Aceite DEMO",categoria:"Repuestos DEMO",unidad:"L",tipo:"almacenable",costo:20,precio_minorista:35},
 {...base,legacy_id:"manual-servicio",slug:null,nombre:"Afinamiento DEMO",categoria:"Servicios DEMO",tipo:"servicio",costo:30,precio_minorista:100}
];
const existencias=[
 {legacy_id:"manual-e1",producto_legacy_id:"manual-filtro",almacen_legacy_id:"DEMO-A1",fisico:10},
 {legacy_id:"manual-e2",producto_legacy_id:"manual-aceite",almacen_legacy_id:"DEMO-A1",fisico:20},
 {legacy_id:"manual-e3",producto_legacy_id:"manual-filtro",almacen_legacy_id:"DEMO-A2",fisico:5}
];
const result=ok(await c.rpc("importar_catalogo_legacy",{datos:{empresa,productos,existencias}}),"apertura");
assert.equal(result.apertura_previamente_cerrada,false);
assert.deepEqual(result.diferencias,[]);
const accounts=[];
for(const [alias,rol,max] of [["admin","admin",0],["vendedor","vendedor",20],["mecanico1","mecanico",0],["mecanico2","mecanico",0],["caja","caja",0]]){
 const email=alias+"@example.test",password="Demo-"+randomUUID()+"-Aa1!";
 const user=ok(await c.auth.admin.createUser({email,password,email_confirm:true}),"alta "+alias).user;
 ok(await c.from("perfiles").insert({id:user.id,nombre:"DEMO "+alias,rol,activo:true,max_descuento:max,debe_cambiar_password:false}),"perfil "+alias);
 accounts.push({email,password,rol});
}
console.log("Seed local: 3 productos/servicios, 3 saldos de apertura, 5 cuentas. Enrolar TOTP de admin al entrar.");
console.table(accounts);
JS
)
```

Nota: el preflight de tablas privadas se realiza por SQL de lectura en el único contenedor local, sin ampliar los permisos de la service role ni alterar RLS. La creación de perfiles y la importación reutilizan los permisos y RPC comprobados por CI. Si falla alguna comprobación, detenerse. Las cuentas se crean con contraseña inicial ya establecida únicamente para la prueba; el admin sigue necesitando MFA AAL2.

### Datos y valores esperados

| Concepto | Precio catálogo | Costo privado | Saldo inicial |
|---|---:|---:|---:|
| Filtro DEMO | 50.00 | 12.00 | 10 A1 + 5 A2 = 15 |
| Aceite DEMO (L) | 35.00 | 20.00 | 20 A1 |
| Afinamiento DEMO | 100.00 | 30.00 | No controla stock |

Crear manualmente dos vehículos ficticios durante el ensayo: DEMO01 (Propietario DEMO A, marca Demo, modelo A, 10000 km); DEMO02 (Propietario DEMO B, marca Demo, modelo B, 20000 km). No usar DNI, VIN, teléfonos, firmas o fotografías de personas reales. Preparar dos PNG/JPEG/WebP pequeños y distintos: una tarjeta que diga FOTO DEMO y otra FIRMA DEMO, sin datos personales; preparar también un TXT y una imagen mayor a 3 MiB para pruebas negativas. El seed no crea visitas ni órdenes: el objetivo es recorrer su alta.

## 3. Guion funcional por rol

### A. Admin — configuración y catálogo

- [ ] Iniciar sesión. Comprobar que el panel exige MFA, enrolar TOTP con una aplicación autenticadora de pruebas y verificar que no se accede a funciones administrativas antes de AAL2. No compartir QR/secretos ni capturarlos.
- [ ] Abrir /sistema/config. Establecer IGV 18%, precio sin IGV, descuento global 10%, vigencia 15 días, stock negativo desactivado y exigir acta de ingreso cerrada activado. Guardar, recargar y comprobar persistencia.
- [ ] Abrir /sistema/productos y detalle de Filtro DEMO. Ver precio S/50 y costo S/12. En /sistema/productos/categorias crear categoría temporal, renombrar, inactivar y eliminar si no tiene productos. Intentar eliminar Repuestos DEMO: debe rechazarse.
- [ ] Crear un producto temporal con código MANUAL-01 y luego intentar duplicar el código: debe fallar. Crear/editar servicio sin stock; no se debe permitir control de stock para servicio. Verificar que publicar_web no habilita nuevas rutas públicas.
- [ ] Abrir /sistema/inventario/ajuste, elegir Filtro DEMO A1, registrar +1 con motivo PRUEBA MANUAL. Saldo A1 11, agregado 16. Intentar −12: bloqueo sin alterar saldo. Revisar auditoría (actor, fecha, motivo, antes/después). Mantener el filtro activo hasta terminar el flujo.

### B. Vendedor — ingreso, cotización y asignación

- [ ] Entrar como vendedor. Consultar Filtro DEMO: precio sí; costo no (ni por URL directa a detalle, edición o búsqueda). No debe administrar categorías, configuración, seguridad ni ajustes de stock. Abrir URLs administrativas conocidas directamente: rechazo o redirección, no solo menú oculto.
- [ ] En /sistema/taller registrar DEMO01 y su propietario; ingresar con 10010 km, combustible 1/2 y observación ficticia. Ver visita ingresada y acta de ingreso. Intentar duplicar el ingreso abierto; debe rechazarse.
- [ ] Crear cotización desde la visita: 2 Filtros DEMO y 1 Afinamiento DEMO, ambos con 0% de descuento. Debe mostrar subtotal S/200.00, IGV S/36.00 y total S/236.00. Guardar borrador, revisar PDF de borrador.
- [ ] Editar borrador: descuento 15% en la línea del filtro, 0% en el servicio. Esperar descuento S/15.00, subtotal S/185.00, IGV S/33.30 y total S/218.30. Intentar enviar: debe requerir autorización admin (límite menor entre global 10% e individual 20%). Vendedor no puede autorizar el exceso.
- [ ] En sesión admin autorizar descuento; volver a vendedor y enviar. Ver correlativo único COT-..., vigencia y registro histórico. Registrar aceptación del cliente ficticio. El documento aprobado no ofrece edición; abrir URL de edición directamente, debe rechazarla. Descargar PDF y anotar ID, número y total.
- [ ] Crear una revisión de la aprobada antes de generar orden; verificar revisión 2 y preservación del PDF/importes originales. Para continuar, usar revisión 2 con los mismos conceptos y descuento 0%, enviarla y aprobarla. Total S/236.00. No convertir la revisión anterior: debe rechazarse.
- [ ] Convertir revisión 2 en orden de trabajo, asignar a mecanico1, instrucciones técnicas ficticias y garantía 30 días. El acta aún en borrador no impide crear la orden; estado Asignado. Anotar número OT e ID. No debe duplicarse al reintentar la conversión.
- [ ] Crear DEMO02 y otra visita, cotizar, aprobar y asignar a mecanico2. Cargar una foto DEMO distinta y una firma ficticia en su acta; guardar checklist y cerrar. Usar esta orden para probar aislamiento. Anotar su URL de orden y evidencia sin compartir URLs firmadas.
- [ ] Para rechazo/anulación probar con una tercera visita ficticia: enviar y rechazar con motivo, crear revisión; una cotización enviada/aprobada sin orden puede anularse por admin con motivo sin destruir original. No anular la cotización principal ya vinculada. Para vencimiento consultar una cotización cuya fecha límite ya pasó (preparar una en un entorno desechable mediante el fixture de CI, o dejar transcurrir su fecha real de Lima; no cambiar el reloj de producción). Ver vencida e historial; no enviar ni aprobar. La prueba automática 08 cubre todos los estados sin esperar un día.

### C. Mecánico — aislamiento, inicio y ejecución

- [ ] Entrar como mecanico1. En /sistema/taller ver su orden DEMO01, instrucciones, placa, actividades, materiales con nombre/cantidad. No debe ver DEMO02 ni sus órdenes, cotizaciones, precios, costos, descuentos, impuestos, inventario general, directorio de clientes ni configuración.
- [ ] Pegar URL directa de la orden DEMO02 y del PDF técnico ajeno, y URL de una cotización: deben rechazarse. No confundir una URL firmada ya entregada (portadora hasta expirar) con permiso para generar una URL nueva. Verificar evidencia ajena intentando abrir su orden, no reutilizando un token compartido.
- [ ] Intentar iniciar DEMO01 sin acta de ingreso cerrada: mensaje claro, no avanzar. No puede editar acta ni subir firma.
- [ ] En sesión vendedor abrir acta DEMO01, completar carrocería/interior/accesorios/documentación, condición y nombre de firmante ficticio; marcar conformidad. Intentar cerrar sin archivos: rechazo. Intentar subir TXT y archivo superior a 3 MiB: rechazo. Subir foto y firma válidas y cerrar. Recargar: acta cerrada e inmutable. Intentar nueva carga/edición: rechazo.
- [ ] En sesión mecanico1 recargar orden. Ver solo sus evidencias y abrirlas con enlace firmado; no guardar URLs en capturas. El archivo debe abrirse dentro del plazo. La interfaz solicita 300 s; conservar enlace únicamente en entorno ficticio y comprobar que expira sin solicitar uno nuevo. El ensayo CI prueba vencimiento real corto y denegación a otro usuario por API.
- [ ] Iniciar trabajo ahora: En proceso. Marcar listo: estado Listo. Repetir con mecanico2 y comprobar la simetría del aislamiento sin finalizar DEMO02 si se desea mantener como caso de control.

### D. Vendedor/admin — entrega y cierre

- [ ] Desde DEMO01 listo, registrar kilometraje de salida 10020 y observaciones. Debe pasar a Entregado, generar acta de salida y calcular garantía desde entrega (30 días calendario con fecha de Lima). Intentar un kilometraje menor al ingreso en una prueba separada: rechazo.
- [ ] Abrir acta de salida, comprobar condición/checklist, cargar foto y firma DEMO, conformidad y cerrar. Descargar ambos PDF de acta después del cierre. En esta fase la entrega puede crear un acta de salida en borrador; cerrarla es un paso posterior del guion.
- [ ] Ver historial de vehículo y garantía. Consultar la cotización y orden originales tras inactivar Filtro DEMO como admin. Deben conservar los nombres, cantidades y precios históricos; el producto inactivo no debe poder agregarse a nuevas cotizaciones. Verificar kardex y stock: el flujo de orden **no** descuenta materiales automáticamente en esta fase.
- [ ] Como admin cancelar una orden de ensayo sin movimientos (usar otra visita o DEMO02 si no se finalizó), con motivo. Debe conservarse como cancelada. La protección de una orden con movimientos asociados se verifica en CI; el consumo automático y la generación de movimientos por orden no están implementados en la UI de esta fase. No fabricar un movimiento real para esta comprobación.

### E. Caja — consulta, no cobro

- [ ] Entrar como caja. Consultar cliente/vehículo, visita, cotización aprobada, importes comerciales, catálogo y existencias en modo lectura, orden y actas según políticas de rol. Descargar los documentos permitidos.
- [ ] No ver costos ni auditoría administrativa. No crear o editar cotizaciones, autorizar descuentos, asignar/iniciar/finalizar/cancelar órdenes, registrar ingresos/salidas, ajustar stock, gestionar categorías o configuración. Intentar acceso directo a rutas de escritura; no debe haber efecto.
- [ ] Confirmar que no existe un flujo de cobro, arqueo, venta fiscal o facturación electrónica operativo: no simular que el importe fue pagado. Es alcance posterior.

### F. Cierre de sesión y acceso anónimo

- [ ] Cerrar sesión en cada perfil y volver a abrir rutas y PDF protegidos: login/rechazo, sin datos de la sesión anterior. Probar atrás/recarga y sesiones separadas. No publicar evidencias ni firmar con identidades reales.

## 4. Checklist visual (registrar resultado por pantalla y dispositivo)

| Pantalla | Escritorio 1440×900 y 1280×720 | Móvil 390×844 y 360×800 | Observación / captura |
|---|---|---|---|
| Login y MFA | [ ] | [ ] | |
| Menú, dashboard, temas | [ ] | [ ] | |
| Catálogo, búsqueda, detalle, categorías | [ ] | [ ] | |
| Configuración e inventario/ajuste | [ ] | [ ] | |
| Clientes, vehículos y ficha de visita | [ ] | [ ] | |
| Cotizaciones y editor de líneas | [ ] | [ ] | |
| Orden técnica y evidencias | [ ] | [ ] | |
| Actas de ingreso/salida y carga de archivos | [ ] | [ ] | |
| Reporte del taller | [ ] | [ ] | |

En cada pantalla comprobar: [ ] sin solapamientos/recortes ni scroll horizontal global (tabla puede tener contenedor desplazable), [ ] botones y campos alcanzables con tacto, [ ] etiquetas visibles, [ ] foco y navegación Tab/Enter, [ ] errores comprensibles, [ ] contraste y temas, [ ] búsqueda/estados vacíos, [ ] recarga y retorno, [ ] teclado móvil no tapa acciones, [ ] importes y fechas legibles, [ ] ausencia de información prohibida por rol. Probar Chrome/Chromium y Firefox; Safari móvil físico si disponible, dejar constancia si no.

## 5. Revisión de PDF

| Documento | Contenido a comprobar | Resultado |
|---|---|---|
| Cotización borrador | Marca BORRADOR, revisión, cliente/vehículo, vigencia, concepto, cantidad, precio, descuento, IGV, total | [ ] |
| Cotización aprobada y revisión | Correlativo, estado, fechas Lima, modalidad IGV, importes correctos, sin costos; revisión antigua conserva importes | [ ] |
| Orden técnica | Correlativo, placa, fecha, instrucciones, materiales/actividades, cantidades, garantía; sin precios, costos ni descuentos | [ ] |
| Acta ingreso | Correlativo, fecha, km, combustible, observaciones, condición, checklist, firmante, conformidad, orden vinculada | [ ] |
| Acta salida | Correlativo, fecha, km y datos de entrega; sin BORRADOR al cerrar | [ ] |

Verificar logo y encabezado, ortografía, caracteres acentuados, símbolos de moneda, saltos de página, textos largos, márgenes A4, impresión y legibilidad en teléfono. Abrir y descargar desde roles autorizados y rechazar los no autorizados. Las fotografías y firmas se consultan en Storage privado desde la interfaz: **el PDF actual no incrusta sus imágenes**; comprobar el texto del firmante y el expediente privado por separado. Si administración exige imágenes embebidas, anotarlo como requisito pendiente, no darlo por implementado. No presentar PDF interno como factura/boleta.

## 6. Acta de aceptación visual (rellenar después de ejecutar)

- Commit probado: __________
- Entorno (solo identificador de prueba): __________
- Fecha y responsable: __________
- Navegadores/dispositivos: __________
- Incidencias críticas / mayores / menores: __________
- Evidencias privadas (rutas sin secretos): __________
- [ ] Todos los roles y flujo completo verificados.
- [ ] Pantallas y PDF aprobados.
- [ ] Confirmación explícita del responsable para marcar criterio 14.
- [ ] Decisiones de administradora registradas por separado.

Resultado: PENDIENTE. No autoriza migrar, fusionar ni publicar; requiere autorización independiente. Al terminar, cerrar sesiones y detener exclusivamente el stack local de prueba (`supabase stop`); eliminarlo solo si se confirma que sus datos son desechables.

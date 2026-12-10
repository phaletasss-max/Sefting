import type { roles } from "./schema.ts";

export type RolGuia = (typeof roles)[number];
type Paso = { titulo: string; detalle: string; href: string; comprobar: string };
type Guia = { titulo: string; pasos: Paso[] };
export const guias: Record<RolGuia, Guia> = {
 vendedor: {
  titulo: "Recepción y ventas",
  pasos: [
   {titulo:"Registrar ingreso",detalle:"Busca la placa en Taller y vehículos. Registra cliente, vehículo, kilometraje, combustible y motivo; la revisión del acta puede quedar pendiente.",href:"/sistema/taller#vehiculos",comprobar:"Visita y orden creadas; kilometraje y combustible correctos."},
   {titulo:"Asignar diagnóstico y cotizar",detalle:"Asigna un mecánico para diagnóstico. Desde la visita crea una cotización con servicios y repuestos, envíala al cliente y registra su aprobación.",href:"/sistema/cotizaciones",comprobar:"Versión aprobada y reserva de repuestos, si corresponde."},
   {titulo:"Completar acta y controlar trabajo",detalle:"Completa revisión, daños, llaves y firma en acta de ingreso. Sigue la orden; verifica control de calidad antes de convertir a venta.",href:"/sistema/taller#tablero",comprobar:"Acta completa, orden terminada y visita lista."},
   {titulo:"Convertir a venta",detalle:"Usa la cotización aprobada. Revisa que los totales coincidan y deriva el cobro a caja.",href:"/sistema/ventas",comprobar:"Una venta por cotización, con líneas e importe correctos."},
   {titulo:"Entrega",detalle:"Comprueba cobro o autorización de saldo. Genera acta de salida, recoge firma y conformidad y entrega el vehículo.",href:"/sistema/actas",comprobar:"Acta de salida e historial de entrega; no omitir discrepancias."},
  ],
 },
 mecanico: {
  titulo:"Mecánica",
  pasos:[
   {titulo:"Mis órdenes",detalle:"Abre una orden asignada y confirma instrucciones. No debes ver precios de venta, costos, cobros ni órdenes ajenas.",href:"/sistema/taller",comprobar:"Solo tus órdenes autorizadas."},
   {titulo:"Diagnóstico y tareas",detalle:"Registra diagnóstico y notas; inicia y termina tareas. Comunica adicionales a recepción antes de realizar trabajo extra.",href:"/sistema/taller",comprobar:"Notas y cronómetro registrados."},
   {titulo:"Materiales y evidencias",detalle:"Registra consumo de repuestos autorizados y fotos de avance. Si usas modo sin conexión, comprueba sincronización al volver a conectarte.",href:"/sistema/taller",comprobar:"Cantidades correctas y evidencias sincronizadas."},
   {titulo:"Control de calidad",detalle:"Pasa la orden a control de calidad; recepción o administración revisa antes de darla por terminada.",href:"/sistema/taller",comprobar:"No se declara entrega ni cobro desde mecánica."},
  ],
 },
 caja:{
  titulo:"Caja",
  pasos:[
   {titulo:"Abrir turno",detalle:"Cuenta el fondo inicial y abre tu turno. No compartas tu usuario.",href:"/sistema/caja",comprobar:"Un único turno abierto."},
   {titulo:"Registrar cobro",detalle:"Busca la venta y verifica importe, saldo y medio. Registra referencias de operaciones no efectivas cuando corresponda.",href:"/sistema/ventas",comprobar:"Cobro visible y saldo conciliado."},
   {titulo:"Documentos",detalle:"Descarga la nota de venta interna o los documentos disponibles. Solicita a administración la emisión fiscal; un borrador no tiene validez tributaria.",href:"/sistema/facturacion",comprobar:"No se presenta una simulación como comprobante real."},
   {titulo:"Arqueo y cierre",detalle:"Cuenta efectivo, compara el esperado y justifica cualquier diferencia antes de cerrar.",href:"/sistema/caja",comprobar:"Turno cerrado con arqueo y diferencia documentada."},
  ],
 },
 almacen:{
  titulo:"Almacén",
  pasos:[
   {titulo:"Consultar existencias",detalle:"Revisa físico, reservado y disponible por almacén. No uses costos ni importes de venta para operar stock.",href:"/sistema/inventario",comprobar:"Cantidades visibles, sin precios ni costos restringidos."},
   {titulo:"Identificar producto",detalle:"Consulta el catálogo por nombre o código. Solicita correcciones de maestros a administración.",href:"/sistema/productos",comprobar:"Producto y unidad correctos."},
   {titulo:"Recepción",detalle:"Abre una orden de compra autorizada, registra cantidades realmente recibidas y conserva la referencia. No registres pagos.",href:"/sistema/compras",comprobar:"Stock y recepción conciliados; saldo pendiente de recibir visible."},
  ],
 },
 admin:{
  titulo:"Administración",
  pasos:[
   {titulo:"Configuración y seguridad",detalle:"Revisa datos de empresa, series, régimen, usuarios y límites de descuento. Usa verificación en dos pasos.",href:"/sistema/configuracion",comprobar:"Parámetros y roles confirmados; credenciales fuera del repositorio."},
   {titulo:"Compras, inventario y ajustes",detalle:"Revisa aprobación de compras, recepciones, kardex, ajustes justificados y costos.",href:"/sistema/compras",comprobar:"Cantidades, costos y cuentas por pagar conciliados."},
   {titulo:"Ventas, caja y devoluciones",detalle:"Verifica ventas, saldos, cobros, descuentos y propuestas de devolución. No actives flujos aún pendientes de montaje.",href:"/sistema/ventas",comprobar:"Documentos, inventario, saldo y caja coinciden."},
   {titulo:"Facturación",detalle:"Revisa alertas fiscales, ambiente y proveedor. No emitas en producción hasta homologación y autorización.",href:"/sistema/facturacion/sunat",comprobar:"Simulación separada de emisión real; incidencias revisadas."},
   {titulo:"Diagnóstico y operación",detalle:"Comprueba migraciones, respaldo y restauración, permisos y aceptación por cada rol antes de publicar.",href:"/sistema/diagnostico",comprobar:"Evidencia de pruebas y aprobación del responsable."},
  ],
 },
};

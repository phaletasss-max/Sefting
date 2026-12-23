export const menu = [
  ["dashboard", "Dashboard", "Operación"],
  ["pendientes", "Por hacer", "Operación"],
  ["cotizaciones", "Cotizaciones de servicio", "Operación"],
  ["ventas", "Ventas", "Operación"],
  ["clientes", "Clientes", "Operación"],
  ["taller", "Taller y vehículos", "Operación"],
  ["inventario", "Existencias del taller", "Logística y stock"],
  ["productos", "Repuestos e insumos", "Logística y stock"],
  ["servicios", "Servicios", "Logística y stock"],
  ["compras", "Compras y proveedores", "Abastecimiento"],
  ["cxp", "Cuentas por pagar", "Abastecimiento"],
  ["facturacion", "Facturación de servicios", "Finanzas"],
  ["declaracion", "General y declaración", "Finanzas"],
  ["caja", "Caja y tesorería", "Finanzas"],
  ["contabilidad", "Contabilidad", "Finanzas"],
  ["reportes", "Reportes", "Gestión"],
  ["promociones", "Promociones", "Finanzas"],
  ["seguridad", "Seguridad y auditoría", "Sistema"],
  ["regimen", "Régimen tributario", "Sistema"],
  ["configuracion", "Configuración", "Sistema"],
] as const;

/** Módulos del rol almacén (PT-31.1): stock, productos y recepción de compras, sin dinero. */
export const modulosAlmacen = new Set<string>([
  "pendientes",
  "inventario",
  "productos",
  "compras",
]);

/** Rutas del panel que puede abrir el rol almacén; el resto lo lleva a existencias. */
export function rutaPermitidaAlmacen(ruta: string) {
  const dentro = (base: string) => ruta === base || ruta.startsWith(base + "/");
  return (
    [
      "/sistema/pendientes",
      "/sistema/inventario",
      "/sistema/productos",
      "/sistema/compras",
      "/sistema/cuenta",
    ].some(dentro) || dentro("/sistema/documento/transferencia")
  );
}

export const modulosHabilitados = new Set<string>([
  "dashboard",
  "pendientes",
  "cotizaciones",
  "ventas",
  "clientes",
  "taller",
  "inventario",
  "productos",
  "servicios",
  "compras",
  "cxp",
  "caja",
  "reportes",
  "facturacion",
  "declaracion",
  "contabilidad",
  "seguridad",
  "configuracion",
  "regimen",
]);

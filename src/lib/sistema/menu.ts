export const menu = [
  ["dashboard", "Dashboard", "Operación"],
  ["cotizaciones", "Cotizaciones", "Operación"],
  ["clientes", "Clientes", "Operación"],
  ["taller", "Taller y vehículos", "Operación"],
  ["inventario", "Existencias del taller", "Logística y stock"],
  ["productos", "Productos y repuestos", "Logística y stock"],
  ["servicios", "Servicios", "Logística y stock"],
  ["compras", "Compras y proveedores", "Abastecimiento"],
  ["cxp", "Cuentas por pagar", "Abastecimiento"],
  ["caja", "Caja y tesorería", "Finanzas"],
  ["reportes", "Reporte del taller", "Gestión"],
  ["promociones", "Promociones", "Finanzas"],
  ["seguridad", "Seguridad y auditoría", "Sistema"],
  ["config", "Configuración", "Sistema"],
] as const;

export const modulosHabilitados = new Set<string>([
  "dashboard",
  "cotizaciones",
  "clientes",
  "taller",
  "inventario",
  "productos",
  "servicios",
  "reportes",
  "seguridad",
  "config",
]);

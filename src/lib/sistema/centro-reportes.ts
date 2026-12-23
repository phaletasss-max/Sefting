/** Catálogo del centro de reportes (PT-35.1): cada reporte con sus descargas y quién lo ve. */
type Formato = { nombre: string; href: string };
export type Reporte = {
  titulo: string;
  detalle: string;
  /** Pantalla donde se consulta con filtros. */
  ruta?: string;
  formatos: Formato[];
  roles: string[];
};

const todos = ["admin", "vendedor", "caja"];
const dinero = ["admin", "caja"];
const admin = ["admin"];

const ultimoDia = (periodo: string) => {
  const [a, m] = periodo.split("-").map(Number);
  return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
};

/** Grupos visibles para el rol; las descargas del mes usan `periodo` (AAAA-MM). */
export function centroReportes(
  periodo: string,
  rol: string,
  hoy: string,
  /** Sin su SQL aplicado, Contabilidad no tiene qué descargar. */
  contabilidadActiva = true,
) {
  const fechas = `desde=${periodo}-01&hasta=${ultimoDia(periodo)}`;
  const excel = (href: string): Formato => ({ nombre: "Excel", href });
  const conPdf = (href: string): Formato[] => [
    excel(href),
    { nombre: "PDF", href: `${href}&formato=pdf` },
  ];
  const corte = ultimoDia(periodo) < hoy ? ultimoDia(periodo) : hoy;
  const grupos: { titulo: string; nota: string; reportes: Reporte[] }[] = [
    {
      titulo: "Ventas y clientes",
      nota: "Del mes elegido",
      reportes: [
        {
          titulo: "Ventas",
          detalle: "Cada venta con su saldo y comprobante.",
          ruta: `/sistema/ventas?${fechas}`,
          formatos: [excel(`/sistema/ventas/exportar?${fechas}`)],
          roles: todos,
        },
        {
          titulo: "Ventas por cliente y artículo",
          detalle: "Quién compra más y qué se vende más.",
          ruta: `/sistema/reportes/gerencia?periodo=${periodo}`,
          formatos: conPdf(
            `/sistema/reportes/gerencia/exportar?periodo=${periodo}`,
          ),
          roles: admin,
        },
        {
          titulo: "Ventas por mecánico",
          detalle: "Según el responsable de la orden de trabajo.",
          ruta: `/sistema/reportes/gerencia/mecanicos?periodo=${periodo}`,
          formatos: conPdf(
            `/sistema/reportes/gerencia/mecanicos/exportar?periodo=${periodo}`,
          ),
          roles: admin,
        },
      ],
    },
    {
      titulo: "Caja y cuentas",
      nota: "Las cuentas muestran el saldo de hoy",
      reportes: [
        {
          titulo: "Cuentas por cobrar",
          detalle: "Saldos por cliente y antigüedad.",
          ruta: "/sistema/cxc",
          formatos: conPdf("/sistema/cxc/excel?vista=demo"),
          roles: todos,
        },
        {
          titulo: "Cuentas por pagar",
          detalle: "Deudas con proveedores y vencimientos.",
          ruta: "/sistema/cxp",
          formatos: conPdf("/sistema/cxp/exportar?estado=pendientes"),
          roles: dinero,
        },
        {
          titulo: "Turnos de caja",
          detalle: "Aperturas, cierres y diferencias del mes.",
          ruta: `/sistema/caja?${fechas}`,
          formatos: [excel(`/sistema/caja/exportar?${fechas}`)],
          roles: dinero,
        },
        {
          titulo: "Flujo de caja proyectado",
          detalle: "Lo que entra y sale en los próximos 90 días.",
          ruta: "/sistema/reportes/flujo",
          formatos: [],
          roles: admin,
        },
      ],
    },
    {
      titulo: "Compras e inventario",
      nota: "Del mes elegido",
      reportes: [
        {
          titulo: "Compras",
          detalle: "Órdenes de compra del mes.",
          ruta: `/sistema/compras?${fechas}`,
          formatos: [excel(`/sistema/compras/exportar?${fechas}`)],
          roles: admin,
        },
        {
          titulo: "Rotación y stock crítico",
          detalle: "Qué se mueve, qué no y qué falta comprar.",
          ruta: `/sistema/reportes/gerencia/inventario?periodo=${periodo}`,
          formatos: conPdf(
            `/sistema/reportes/gerencia/inventario/exportar?periodo=${periodo}`,
          ),
          roles: admin,
        },
        {
          titulo: "Inventario valorizado",
          detalle: `Existencias con su costo al ${corte.split("-").reverse().join("/")}.`,
          ruta: `/sistema/inventario/valorizado?fecha=${corte}`,
          formatos: [
            excel(`/sistema/inventario/valorizado/excel?fecha=${corte}`),
          ],
          roles: admin,
        },
      ],
    },
    {
      titulo: "Contador y SUNAT",
      nota: "Del mes elegido",
      reportes: [
        {
          titulo: "Paquete del contador",
          detalle: "Estados, libro diario y registros en un solo Excel.",
          ruta: `/sistema/contabilidad?periodo=${periodo}`,
          formatos: [
            excel(`/sistema/contabilidad/exportar?periodo=${periodo}`),
          ],
          roles: admin,
        },
        {
          titulo: "Registro de Ventas",
          detalle: "Boletas, facturas y notas de crédito.",
          ruta: `/sistema/reportes/registros?periodo=${periodo}`,
          formatos: [
            excel(
              `/sistema/reportes/registros/exportar?tipo=ventas&periodo=${periodo}`,
            ),
          ],
          roles: dinero,
        },
        {
          titulo: "Registro de Compras",
          detalle: "Compras con comprobante del proveedor.",
          ruta: `/sistema/reportes/registros?periodo=${periodo}`,
          formatos: [
            excel(
              `/sistema/reportes/registros/exportar?tipo=compras&periodo=${periodo}`,
            ),
          ],
          roles: dinero,
        },
        {
          titulo: "Declaración del mes",
          detalle: "IGV y renta estimados con lo emitido.",
          ruta: `/sistema/declaracion?vista=declaracion&periodo=${periodo}`,
          formatos: [],
          roles: dinero,
        },
        {
          titulo: "Comparativo de 12 meses",
          detalle: "Ventas, costo, gastos y resultado mes a mes.",
          ruta: `/sistema/contabilidad/comparativo?periodo=${periodo}`,
          formatos: [],
          roles: admin,
        },
      ],
    },
  ];
  return grupos
    .map((g) => ({
      ...g,
      reportes: g.reportes
        .filter((r) => r.roles.includes(rol))
        .map((r) =>
          !contabilidadActiva && r.ruta?.startsWith("/sistema/contabilidad")
            ? { ...r, detalle: "Contabilidad por activar.", formatos: [] }
            : r,
        ),
    }))
    .filter((g) => g.reportes.length > 0);
}

import { z } from "zod";
import { regimenesTributarios } from "./regimenes.ts";
import type { Hoja } from "./xlsx.ts";

const n = z.coerce.number();

/** Respuesta de dashboard_erp(vista, año). */
export const resumenDashboard = z.object({
  vista: z.enum(["demo", "ruc"]),
  anio: n,
  anio_en_curso: z.boolean(),
  anios: z.array(n),
  regimen_tributario: z.enum(["NRUS", "RER", "RMT", "GENERAL"]).nullable(),
  ruc: z.string().nullable(),
  ventas_anio: n,
  ventas_cantidad_anio: n,
  ventas_anio_anterior: n,
  ventas_totales_anio: n,
  ventas_fiscales_anio: n,
  ventas_hoy: n,
  compras_anio: n,
  compras_cantidad_anio: n,
  compras_anio_anterior: n,
  cxp_pendiente: n,
  cxp_compras: n.optional(),
  cxp_manual: n.optional(),
  cxp_saldo_favor: n.optional(),
  productos_activos: n,
  servicios_activos: n,
  caja_efectivo: n,
  caja_turnos_abiertos: n,
  cobros_hoy: z.record(z.string(), n),
  reembolsos_parciales_hoy: n.optional(),
  cxc_pendiente: n.optional(),
  cpe: z.record(z.string(), z.object({ cantidad: n, importe: n })),
  doce_meses: z.array(
    z.object({ mes: z.string(), ventas: n, compras: n, diferencia: n }),
  ),
  top_productos: z.array(
    z.object({ nombre: z.string(), tipo: z.string(), cantidad: n, base: n }),
  ),
});
export type ResumenDashboard = z.infer<typeof resumenDashboard>;

export { regimenesTributarios };

export const estadosCpeDashboard = [
  ["aceptado", "Aceptados"],
  ["pendiente", "Pendientes"],
  ["enviando", "Enviando"],
  ["incierto", "Por confirmar"],
  ["rechazado", "Rechazados"],
  ["preparado", "Preparados"],
  ["anulado", "Dados de baja"],
] as const;

/** Variación porcentual frente al periodo anterior; null si no hay base de comparación. */
export function variacion(actual: number, anterior: number): number | null {
  if (!anterior) return null;
  return (actual - anterior) / Math.abs(anterior);
}

/** Año en curso en Lima, la zona horaria con la que la base agrupa las ventas. */
export function anioActualLima(ahora = new Date()) {
  return Number(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Lima",
      year: "numeric",
    }).format(ahora),
  );
}

/** Año pedido en la URL, entre 2000 y el año en curso; si no es válido, el año en curso. */
export function anioElegido(texto: string | undefined, actual: number) {
  const valor = Number(texto);
  return Number.isInteger(valor) && valor >= 2000 && valor <= actual
    ? valor
    : actual;
}

const redondear = (valor: number) => Math.round(valor * 100) / 100;

/** Hojas del libro de Excel exportado desde el dashboard. */
export function hojasDashboard(datos: ResumenDashboard): Hoja[] {
  const periodo = datos.anio_en_curso
    ? `${datos.anio} (hasta hoy)`
    : String(datos.anio);
  const vista =
    datos.vista === "demo"
      ? "General: ventas vigentes netas por fecha original (no registro fiscal histórico)"
      : "RUC: solo ventas aceptadas por SUNAT";
  return [
    {
      nombre: "Resumen",
      anchos: [38, 18, 18],
      filas: [
        ["Indicador", `Año ${periodo}`, `Año ${datos.anio - 1}*`],
        ["Vista", vista, null],
        [
          "Ventas (S/)",
          redondear(datos.ventas_anio),
          redondear(datos.ventas_anio_anterior),
        ],
        ["Cantidad de ventas", datos.ventas_cantidad_anio, null],
        [
          "Compras recibidas (S/)",
          redondear(datos.compras_anio),
          redondear(datos.compras_anio_anterior),
        ],
        ["Órdenes de compra recibidas", datos.compras_cantidad_anio, null],
        [
          "Diferencia ventas − compras (S/)",
          redondear(datos.ventas_anio - datos.compras_anio),
          redondear(datos.ventas_anio_anterior - datos.compras_anio_anterior),
        ],
        [
          "Ventas brutas del año (S/)",
          redondear(datos.ventas_totales_anio),
          null,
        ],
        [
          "Ventas con comprobante aceptado (S/)",
          redondear(datos.ventas_fiscales_anio),
          null,
        ],
        [
          "Cuentas por pagar hoy (S/)",
          redondear(datos.cxp_pendiente),
          null,
        ],
        ["CxP compras (S/)", datos.cxp_compras ?? null, null],
        ["CxP manual (S/)", datos.cxp_manual ?? null, null],
        ["Saldo a favor no compensado (S/)", datos.cxp_saldo_favor ?? null, null],
        ["Efectivo en caja hoy (S/)", redondear(datos.caja_efectivo), null],
        ["Productos activos", datos.productos_activos, null],
        ["Servicios activos", datos.servicios_activos, null],
        [
          "Régimen tributario",
          datos.regimen_tributario
            ? regimenesTributarios[datos.regimen_tributario]
            : "Sin definir",
          null,
        ],
        [
          datos.anio_en_curso
            ? "* Mismo periodo del año anterior, hasta la misma fecha."
            : "* Año completo anterior.",
          null,
          null,
        ],
      ],
    },
    {
      nombre: datos.anio_en_curso ? "Últimos 12 meses" : `Meses ${datos.anio}`,
      anchos: [12, 16, 16, 16],
      filas: [
        ["Mes", "Ventas (S/)", "Compras (S/)", "Diferencia (S/)"],
        ...datos.doce_meses.map((m) => [
          m.mes,
          redondear(m.ventas),
          redondear(m.compras),
          redondear(m.diferencia),
        ]),
      ],
    },
    {
      nombre: "Más vendidos",
      anchos: [44, 12, 12, 18],
      filas: [
        ["Producto o servicio", "Tipo", "Cantidad", "Base sin IGV (S/)"],
        ...datos.top_productos.map((p) => [
          p.nombre,
          p.tipo === "servicio" ? "Servicio" : "Repuesto",
          p.cantidad,
          redondear(p.base),
        ]),
      ],
    },
    {
      nombre: "Comprobantes SUNAT",
      anchos: [18, 12, 16],
      filas: [
        ["Estado", "Cantidad", "Importe (S/)"],
        ...estadosCpeDashboard.map(([estado, etiqueta]) => [
          etiqueta,
          datos.cpe[estado]?.cantidad ?? 0,
          redondear(datos.cpe[estado]?.importe ?? 0),
        ]),
      ],
    },
  ];
}

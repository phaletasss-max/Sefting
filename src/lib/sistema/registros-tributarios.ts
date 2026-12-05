import { z } from "zod";
import type { Hoja } from "./xlsx.ts";

const n = z.coerce.number();
const regimen = z.enum(["NRUS", "RER", "RMT", "GENERAL"]).nullable();

/** Respuesta de `registro_ventas_erp(periodo)`. */
export const registroVentas = z.object({
  periodo: z.string(),
  regimen,
  aplica: z.boolean(),
  cantidad: n,
  base: n,
  igv: n,
  total: n,
  no_aceptados: n,
  filas: z.array(
    z.object({
      fecha: z.string(),
      tipo: z.enum(["01", "03", "07"]),
      serie: z.string(),
      numero: n,
      tipo_documento: z.string(),
      documento: z.string(),
      receptor: z.string(),
      base: n,
      igv: n,
      total: n,
      estado: z.string(),
      modifica: z.string().nullable(),
      nota_credito: z.string().nullable(),
      venta: n,
    }),
  ),
});
export type RegistroVentas = z.infer<typeof registroVentas>;

/** Respuesta de `registro_compras_erp(periodo)`. */
export const registroCompras = z.object({
  periodo: z.string(),
  regimen,
  aplica: z.boolean(),
  igv_estimado: z.boolean(),
  cantidad: n,
  base: n,
  igv: n,
  total: n,
  sin_referencia: n,
  filas: z.array(
    z.object({
      fecha: z.string(),
      orden: n,
      referencia: z.string().nullable(),
      vence: z.string().nullable(),
      tipo_documento: z.string().nullable(),
      documento: z.string().nullable(),
      proveedor: z.string(),
      base: n,
      igv: n,
      total: n,
    }),
  ),
});
export type RegistroCompras = z.infer<typeof registroCompras>;

/** Tipos de comprobante (catálogo 01 de SUNAT) que usa el registro. */
export const tiposComprobante: Record<string, string> = {
  "01": "Factura",
  "03": "Boleta",
  "07": "Nota de crédito",
};

const redondear = (valor: number) => Math.round(valor * 100) / 100;
const numero = (valor: number) => String(valor).padStart(8, "0");

/** Libro de Excel del Registro de Ventas de un periodo. */
export function hojasRegistroVentas(r: RegistroVentas): Hoja[] {
  return [
    {
      nombre: `Ventas ${r.periodo}`,
      anchos: [12, 10, 10, 12, 10, 14, 36, 14, 12, 14, 12, 20, 16, 10],
      filas: [
        [
          "Fecha de emisión",
          "Tipo",
          "Serie",
          "Número",
          "Tipo doc. cliente",
          "N.º documento",
          "Cliente",
          "Base imponible",
          "IGV",
          "Total",
          "Estado SUNAT",
          "Modifica a",
          "Nota de crédito",
          "Venta",
        ],
        ...r.filas.map((f) => [
          f.fecha,
          f.tipo,
          f.serie,
          numero(f.numero),
          f.tipo_documento,
          f.documento,
          f.receptor,
          redondear(f.base),
          redondear(f.igv),
          redondear(f.total),
          f.estado,
          f.modifica,
          f.nota_credito,
          f.venta,
        ]),
        [
          "Totales aceptados",
          null,
          null,
          null,
          null,
          null,
          null,
          redondear(r.base),
          redondear(r.igv),
          redondear(r.total),
          null,
          null,
          null,
          null,
        ],
      ],
    },
  ];
}

/** Libro de Excel del Registro de Compras de un periodo. */
export function hojasRegistroCompras(r: RegistroCompras): Hoja[] {
  return [
    {
      nombre: `Compras ${r.periodo}`,
      anchos: [12, 10, 22, 12, 10, 14, 36, 14, 12, 14],
      filas: [
        [
          "Fecha de recepción",
          "Orden",
          "Comprobante del proveedor",
          "Vence",
          "Tipo doc. proveedor",
          "RUC",
          "Proveedor",
          r.igv_estimado ? "Base imponible (estimada)" : "Base imponible",
          r.igv_estimado ? "IGV (estimado)" : "IGV",
          "Total facturado",
        ],
        ...r.filas.map((f) => [
          f.fecha,
          f.orden,
          f.referencia,
          f.vence,
          f.tipo_documento,
          f.documento,
          f.proveedor,
          redondear(f.base),
          redondear(f.igv),
          redondear(f.total),
        ]),
        [
          "Totales",
          null,
          null,
          null,
          null,
          null,
          null,
          redondear(r.base),
          redondear(r.igv),
          redondear(r.total),
        ],
      ],
    },
  ];
}

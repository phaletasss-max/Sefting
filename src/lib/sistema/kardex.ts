import { z } from "zod";
import type { Celda, Hoja } from "./xlsx.ts";

/** Tipos de operación de la Tabla 12 de SUNAT que usa el kardex. */
export const tiposSunat: Record<string, string> = {
  "01": "Venta",
  "02": "Compra",
  "05": "Devolución recibida",
  "06": "Devolución entregada",
  "10": "Salida a producción",
  "11": "Transferencia entre almacenes",
  "13": "Mermas",
  "16": "Saldo inicial",
  "28": "Ajuste por diferencia de inventario",
  "99": "Otros",
};

export const nombreTipoSunat = (codigo: string | null) =>
  codigo ? `${codigo} · ${tiposSunat[codigo] ?? "Otros"}` : "";

const numero = z.coerce.number();
const opcional = z.coerce.number().nullable();

export const filaKardex = z.object({
  orden: z.coerce.number().int(),
  fila: z.enum(["inicial", "movimiento", "final"]),
  id: z.string().nullable(),
  fecha: z
    .union([z.string(), z.date()])
    .transform((v) => (typeof v === "string" ? v : v.toISOString())),
  tipo: z.string().nullable(),
  tipo_sunat: z.string().nullable(),
  documento_tipo: z.string().nullable(),
  documento_serie: z.string().nullable(),
  documento_numero: z.string().nullable(),
  documento: z.string().nullable(),
  referencia: z.string().nullable(),
  entrada: opcional,
  salida: opcional,
  costo_unitario: opcional,
  costo_total: opcional,
  saldo_cantidad: numero,
  costo_promedio: numero,
  saldo_valor: numero,
});
export type FilaKardex = z.infer<typeof filaKardex>;

/** Valida la respuesta de kardex_valorizado_erp; null si no tiene la forma esperada. */
export function leerKardex(datos: unknown): FilaKardex[] | null {
  const r = z.array(filaKardex).safeParse(datos);
  return r.success ? r.data : null;
}

const fechaLima = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

/** Fecha corta en hora de Lima (dd/mm/aaaa). */
export const fechaKardex = (iso: string) => fechaLima.format(new Date(iso));

/** Convierte aaaa-mm-dd en dd/mm/aaaa sin pasar por zonas horarias. */
export const diaKardex = (dia: string) => dia.split("-").reverse().join("/");

const diaLima = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const fechaIso = z.iso.date();

/** Periodo del kardex (aaaa-mm-dd): por defecto, del primer día del mes de Lima a hoy. */
export function periodoKardex(
  desde: string | undefined,
  hasta: string | undefined,
  hoy = new Date(),
) {
  const actual = diaLima.format(hoy);
  const d = fechaIso.safeParse(desde),
    h = fechaIso.safeParse(hasta);
  const periodo = {
    desde: d.success ? d.data : `${actual.slice(0, 8)}01`,
    hasta: h.success ? h.data : actual,
  };
  const dias =
    (Date.parse(periodo.hasta) - Date.parse(periodo.desde)) / 86_400_000;
  return { ...periodo, valido: dias >= 0 && dias <= 3660 };
}

/** Ajuste manual de stock: la variación y el motivo, que es obligatorio (ajustar_stock_erp). */
export const datosAjusteStock = z.object({
  id: z.uuid(),
  producto: z.string().trim().min(1).max(120),
  almacen: z.string().min(1).max(120),
  variacion: z
    .string()
    .trim()
    .transform((valor) => valor.replace(",", "."))
    .pipe(z.string().regex(/^-?\d{1,10}(\.\d{1,4})?$/))
    .refine((valor) => Number(valor) !== 0),
  motivo: z
    .string("Escribe el motivo del ajuste.")
    .trim()
    .min(5, "Escribe el motivo del ajuste (al menos 5 caracteres).")
    .max(240, "El motivo del ajuste admite hasta 240 caracteres."),
});

/** Mensaje para el formulario: el del motivo si es lo que falla; si no, el general. */
export function errorAjusteStock(error: z.ZodError): string {
  return (
    error.issues.find((problema) => problema.path[0] === "motivo")?.message ??
    "Revisa el repuesto, el almacén y la variación."
  );
}

/** Hoja de Excel del kardex valorizado de un repuesto en un almacén. */
export function hojaKardex(
  filas: FilaKardex[],
  titulo: { producto: string; almacen: string; desde: string; hasta: string },
): Hoja {
  const cuerpo: Celda[][] = filas.map((f) =>
    f.fila === "movimiento"
      ? [
          fechaKardex(f.fecha),
          nombreTipoSunat(f.tipo_sunat),
          f.documento_tipo,
          f.documento_serie,
          f.documento_numero,
          f.documento,
          f.entrada,
          f.salida,
          f.costo_unitario,
          f.costo_total,
          f.saldo_cantidad,
          f.costo_promedio,
          f.saldo_valor,
        ]
      : [
          f.fila === "inicial" ? titulo.desde : titulo.hasta,
          f.fila === "inicial" ? "Saldo inicial del periodo" : "Saldo final",
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          null,
          f.saldo_cantidad,
          f.costo_promedio,
          f.saldo_valor,
        ],
  );
  return {
    nombre: "Kardex",
    anchos: [12, 30, 8, 8, 10, 28, 10, 10, 12, 12, 12, 12, 14],
    filas: [
      [
        "Fecha",
        "Tipo de operación (Tabla 12)",
        "Tipo doc.",
        "Serie",
        "Número",
        "Documento",
        "Entrada",
        "Salida",
        "Costo unitario",
        "Costo total",
        "Saldo",
        "Costo promedio",
        "Saldo valorizado",
      ],
      ...cuerpo,
      [],
      [
        `Repuesto: ${titulo.producto}`,
        `Almacén: ${titulo.almacen}`,
        null,
        null,
        null,
        `Periodo: ${titulo.desde} al ${titulo.hasta}`,
      ],
    ],
  };
}

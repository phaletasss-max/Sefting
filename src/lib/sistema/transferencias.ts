import { z } from "zod";
import { documentPdf } from "./pdf.ts";

export const estadosTransferencia = {
  enviada: "En tránsito",
  recibida: "Recibida",
  recibida_con_diferencias: "Recibida con diferencias",
  anulada: "Anulada",
} as const;
export type EstadoTransferencia = keyof typeof estadosTransferencia;

const numero = z.union([z.number(), z.string()]).transform(Number);
const fecha = z
  .union([z.string(), z.date()])
  .transform((valor) =>
    typeof valor === "string" ? valor : valor.toISOString(),
  );
const fechaOpcional = z
  .union([z.string(), z.date(), z.null()])
  .transform((valor) =>
    valor === null
      ? null
      : typeof valor === "string"
        ? valor
        : valor.toISOString(),
  );

export const cabeceraTransferencia = z.object({
  id: z.uuid(),
  numero,
  origen: z.string(),
  destino: z.string(),
  estado: z.enum([
    "enviada",
    "recibida",
    "recibida_con_diferencias",
    "anulada",
  ]),
  nota: z.string().nullable(),
  enviada: fecha,
  recibida: fechaOpcional,
  nota_recepcion: z.string().nullable(),
  motivo_anulacion: z.string().nullable(),
});
export type CabeceraTransferencia = z.infer<typeof cabeceraTransferencia>;

export const lineaTransferencia = z.object({
  orden: numero,
  producto_id: z.string(),
  cantidad: numero,
  recibida: numero.nullable(),
  producto: z
    .object({ nombre: z.string(), unidad: z.string().nullable() })
    .nullable(),
});
export type LineaTransferencia = z.infer<typeof lineaTransferencia>;

export const columnasCabecera =
  "id,numero,origen,destino,estado,nota,enviada,recibida,nota_recepcion,motivo_anulacion";
export const columnasLinea =
  "orden,producto_id,cantidad,recibida,producto:productos(nombre,unidad)";

const cantidad = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 4 });
export const fechaHora = (valor: string) =>
  new Intl.DateTimeFormat("es-PE", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "America/Lima",
  }).format(new Date(valor));

/** Guía interna de la transferencia: acompaña la mercadería y se firma al recibir. */
export function guiaTransferencia(
  t: CabeceraTransferencia,
  lineas: LineaTransferencia[],
  almacenes: Record<string, string>,
  empresa: { nombre: string; ruc: string },
  logo?: Uint8Array,
) {
  const almacen = (codigo: string) =>
    almacenes[codigo] ? `${almacenes[codigo]} (${codigo})` : codigo;
  const recibido = t.estado !== "enviada" && t.estado !== "anulada";
  return documentPdf(
    "Guía interna de transferencia TR-" + t.numero,
    [
      "Origen: " + almacen(t.origen),
      "Destino: " + almacen(t.destino),
      "Enviada: " + fechaHora(t.enviada),
      "Estado: " + estadosTransferencia[t.estado].toUpperCase(),
      ...(t.nota ? ["Nota de envío: " + t.nota] : []),
      ...(t.recibida ? ["Recibida: " + fechaHora(t.recibida)] : []),
      ...(t.nota_recepcion ? ["Nota de recepción: " + t.nota_recepcion] : []),
      ...(t.motivo_anulacion
        ? ["Motivo de anulación: " + t.motivo_anulacion]
        : []),
      "DETALLE",
      ...lineas.map(
        (l) =>
          `${l.orden}. ${l.producto?.nombre ?? l.producto_id} (${l.producto_id}) | Enviado: ${cantidad.format(l.cantidad)} ${l.producto?.unidad ?? ""}` +
          (recibido && l.recibida !== null
            ? ` | Recibido: ${cantidad.format(l.recibida)}`
            : " | Recibido: ________"),
      ),
      "Documento interno de traslado entre almacenes de la empresa; no es guía de remisión SUNAT.",
      "Entrega: __________________________    Recibe: __________________________",
    ],
    logo,
    empresa,
  );
}

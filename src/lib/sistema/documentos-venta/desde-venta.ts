import { z } from "zod";
import {
  esMedioPago,
  fechaLocal,
  type TipoVenta,
  type Venta,
} from "./modelo.ts";

const importe = z.coerce.number().finite().nonnegative();

export const datosDocumentoVenta = z.object({
  venta: z.object({
    id: z.string(),
    numero: z.coerce.number().int().positive(),
    cliente: z.string(),
    documento: z.string().nullable(),
    placa: z.string().nullable(),
    subtotal: importe,
    igv: importe,
    total: importe,
    registrada: z.string(),
    anulada: z.string().nullable(),
    telefono: z.string().nullable(),
    atendido_por: z.string().nullable(),
    // PT-09.4: condición de pago de la venta; sin ella, la venta es al contado.
    forma_pago: z.enum(["contado", "credito"]).optional(),
    credito_vence: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
  }),
  items: z.array(
    z.object({
      orden: z.coerce.number(),
      tipo: z.enum(["servicio", "repuesto"]),
      descripcion: z.string(),
      cantidad: z.coerce.number().positive(),
      subtotal: importe,
      unidad: z.string().nullable(),
    }),
  ),
  cobros: z.array(z.object({ importe, medio: z.string() })),
  devuelto: importe,
  emisor: z
    .object({
      nombre: z.string(),
      nombre_comercial: z.string(),
      ruc: z.string(),
      direccion: z.string(),
      telefono: z.string(),
      correo: z.string(),
    })
    .nullable(),
  cpe: z
    .object({
      tipo: z.enum(["boleta", "factura"]),
      serie: z.string(),
      numero: z.coerce.number().int(),
      estado: z.string(),
      ambiente: z.string(),
      receptor: z.string(),
      documento: z.string(),
      direccion: z.string(),
      fecha_emision: z.string(),
      pdf: z.string().nullable(),
    })
    .nullable(),
});
export type DatosDocumentoVenta = z.infer<typeof datosDocumentoVenta>;

const cent = (valor: number) => Math.round(valor * 100);
const igvPartida = (subtotal: number) => Math.floor((subtotal * 18 + 50) / 100);
const tipoDocumento = (documento?: string | null) =>
  documento && /^\d{8}$/.test(documento)
    ? ("1" as const)
    : documento && /^\d{11}$/.test(documento)
      ? ("6" as const)
      : undefined;
const fmt = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "short",
  timeZone: "America/Lima",
});

/** Documentos que se pueden imprimir para la venta: siempre la nota interna y, si hay CPE, su tipo fiscal. */
export function documentosDisponibles(datos: DatosDocumentoVenta): TipoVenta[] {
  return datos.cpe ? ["nota", datos.cpe.tipo] : ["nota"];
}

export function ventaParaDocumento(
  datos: DatosDocumentoVenta,
  tipo: TipoVenta,
  opciones: { establecimiento?: string | null } = {},
): Venta {
  const { venta, cpe } = datos;
  if (tipo !== "nota" && (!cpe || cpe.tipo !== tipo))
    throw new Error("La venta no tiene ese comprobante");
  const total = cent(venta.total);
  const cobrado = datos.cobros.reduce((s, c) => s + cent(c.importe), 0);
  const saldo = Math.max(total - cobrado, 0);
  const medio = datos.cobros.find((c) => esMedioPago(c.medio))?.medio;
  const observaciones = [
    venta.anulada && `Venta anulada el ${fmt.format(new Date(venta.anulada))}.`,
    datos.devuelto > 0 &&
      `Devolución registrada por S/ ${datos.devuelto.toFixed(2)}.`,
  ]
    .filter(Boolean)
    .join(" ");
  const fiscal = tipo !== "nota" && cpe;
  const documento = fiscal ? cpe.documento : (venta.documento ?? undefined);
  return {
    referencia: venta.id,
    fecha:
      fiscal && fechaLocal(new Date(venta.registrada)).dia !== cpe.fecha_emision
        ? new Date(`${cpe.fecha_emision}T12:00:00-05:00`)
        : new Date(venta.registrada),
    numeracion: fiscal
      ? cpe.serie
        ? `${cpe.serie}-${cpe.numero}`
        : null
      : `NV01-${String(venta.numero).padStart(6, "0")}`,
    estado: fiscal ? "borrador" : "interno",
    emisor: {
      nombre: datos.emisor?.nombre ?? "Sefting",
      ruc: datos.emisor?.ruc ?? "",
      direccion: datos.emisor?.direccion ?? "",
      anexo: opciones.establecimiento?.trim() || null,
      telefono: datos.emisor?.telefono || undefined,
      correo: datos.emisor?.correo || undefined,
    },
    cliente: {
      nombre: fiscal ? cpe.receptor : venta.cliente,
      documento: tipoDocumento(documento) ? documento : undefined,
      tipo: tipoDocumento(documento),
      direccion: fiscal ? cpe.direccion || undefined : undefined,
      telefono: venta.telefono ?? undefined,
      placa: venta.placa ?? undefined,
    },
    lineas: datos.items.map((item) => {
      const subtotal = cent(item.subtotal);
      return {
        descripcion: item.descripcion,
        cantidad: item.cantidad,
        unidad: item.tipo === "servicio" ? "ZZ" : "NIU",
        afectacion: "10",
        subtotal,
        descuento: 0,
        igv: igvPartida(subtotal),
      };
    }),
    pago: {
      forma: venta.forma_pago ?? "contado",
      medio: medio && esMedioPago(medio) ? medio : undefined,
      saldo,
      adelanto: cobrado > 0 && saldo > 0 ? cobrado : null,
      // Al crédito, el saldo pendiente se paga en una cuota en la fecha indicada.
      cuotas:
        venta.forma_pago === "credito" && venta.credito_vence && saldo > 0
          ? [{ fecha: venta.credito_vence, importe: saldo }]
          : [],
    },
    totales: {
      subtotal: cent(venta.subtotal),
      igv: cent(venta.igv),
      total,
    },
    atendidoPor: venta.atendido_por ?? undefined,
    observaciones: observaciones || undefined,
  };
}

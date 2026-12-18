import { z } from "zod";

export const nombresInterruptor = [
  "adicionales_ot",
  "devoluciones_parciales",
  "devoluciones_taller",
  "devoluciones_banco",
] as const;
export type NombreInterruptor = (typeof nombresInterruptor)[number];

/** Qué habilita cada interruptor y qué conviene revisar antes. */
export const descripcionInterruptor: Record<
  NombreInterruptor,
  {
    titulo: string;
    detalle: string;
    antes: string;
    depende?: NombreInterruptor;
  }
> = {
  adicionales_ot: {
    titulo: "Envío de cotizaciones adicionales de la OT",
    detalle:
      "Permite enviar al cliente los trabajos adicionales encontrados durante la orden y convertir lo aprobado en la venta.",
    antes:
      "Revisa una OT de prueba: cantidades enteras y montos exactos. Las cantidades parciales aún no se admiten.",
  },
  devoluciones_parciales: {
    titulo: "Devoluciones parciales de ventas",
    detalle:
      "Permite devolver parte de una venta de mostrador: repone stock al costo de salida y ajusta saldo y cobros.",
    antes:
      "No admite adelantos, dólares, pagos mixtos ni ventas con comprobante electrónico aceptado (esas requieren nota de crédito).",
  },
  devoluciones_taller: {
    titulo: "Devoluciones parciales de ventas de taller",
    detalle:
      "Extiende la devolución parcial a ventas que vienen de una orden de trabajo, consolidando su origen.",
    antes: "Requiere las devoluciones parciales habilitadas.",
    depende: "devoluciones_parciales",
  },
  devoluciones_banco: {
    titulo: "Reembolso por transferencia bancaria",
    detalle:
      "Permite reembolsar una devolución parcial desde una cuenta bancaria en lugar de la caja.",
    antes:
      "Requiere las devoluciones parciales habilitadas y la cuenta bancaria registrada.",
    depende: "devoluciones_parciales",
  },
};

export const interruptores = z.object({
  adicionales_ot: z.boolean(),
  devoluciones_parciales: z.boolean(),
  devoluciones_taller: z.boolean(),
  devoluciones_banco: z.boolean(),
  historial: z.array(
    z.object({
      interruptor: z.enum(nombresInterruptor),
      habilitado: z.boolean(),
      motivo: z.string(),
      registrado: z.string(),
      por: z.string(),
    }),
  ),
});

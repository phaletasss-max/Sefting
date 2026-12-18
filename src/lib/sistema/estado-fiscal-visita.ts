import { z } from "zod";
export const cpeResumen = z.object({
  tipo: z.enum(["boleta", "factura"]),
  serie: z.string(),
  numero: z.number().int().positive(),
  estado: z.enum([
    "preparado",
    "enviando",
    "pendiente",
    "incierto",
    "aceptado",
    "rechazado",
    "anulado",
  ]),
  ambiente: z.enum(["pruebas", "produccion"]),
});
export function estadoFiscalVisita(
  venta: string | null,
  ventaError: boolean,
  cpe: unknown,
  cpeError: boolean,
) {
  if (ventaError || cpeError)
    return {
      estado: "error" as const,
      texto: "No se pudo verificar el estado fiscal.",
    };
  if (!venta)
    return {
      estado: "sin_venta" as const,
      texto: "Sin venta vigente registrada.",
    };
  if (cpe === null)
    return {
      estado: "sin_cpe" as const,
      texto: "Venta registrada, sin comprobante electrónico reservado.",
    };
  const p = cpeResumen.safeParse(cpe);
  if (!p.success)
    return { estado: "error" as const, texto: "Estado fiscal no verificable." };
  const d = p.data,
    numero = d.serie + "-" + d.numero;
  const estados = {
    preparado: "Preparado, no emitido",
    enviando: "En envío",
    pendiente: "Pendiente de respuesta",
    incierto: "Resultado incierto; consultar antes de reenviar",
    aceptado: "Aceptado",
    rechazado: "Rechazado",
    anulado: "Dado de baja ante SUNAT",
  };
  return {
    estado: "cpe" as const,
    texto:
      (d.tipo === "factura" ? "Factura " : "Boleta ") +
      numero +
      " · " +
      estados[d.estado] +
      " · " +
      (d.ambiente === "pruebas"
        ? "PRUEBAS — sin validez tributaria"
        : "Producción"),
    aceptadoProduccion: d.estado === "aceptado" && d.ambiente === "produccion",
  };
}

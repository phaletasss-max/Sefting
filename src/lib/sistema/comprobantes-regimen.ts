import { z } from "zod";

/** Respuesta de `comprobantes_permitidos_erp()`: lo que el régimen vigente deja emitir. */
export const comprobantesPermitidos = z.object({
  regimen: z.enum(["NRUS", "RER", "RMT", "GENERAL"]).nullable(),
  permitidos: z.array(z.enum(["boleta", "factura"])).min(1),
  explicacion: z.string(),
});
export type ComprobantesPermitidos = z.infer<typeof comprobantesPermitidos>;

/** Si la base no responde, no se restringe nada en pantalla: la base igual valida al emitir. */
export const sinRestriccion: ComprobantesPermitidos = {
  regimen: null,
  permitidos: ["boleta", "factura"],
  explicacion: "",
};

/** Lee la respuesta de la base o devuelve la opción sin restricción. */
export function leerComprobantesPermitidos(datos: unknown) {
  const r = comprobantesPermitidos.safeParse(datos);
  return r.success ? r.data : sinRestriccion;
}

/** Aviso para un cliente con RUC cuando el régimen no permite facturas. */
export function avisoClienteConRuc(
  documento: string | null | undefined,
  permitidos: readonly string[],
) {
  return documento?.length === 11 && !permitidos.includes("factura")
    ? "El cliente tiene RUC, pero con Nuevo RUS no se emite factura: solo se le puede entregar una boleta."
    : null;
}

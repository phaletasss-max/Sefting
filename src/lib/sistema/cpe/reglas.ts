/**
 * Detracción (SPOT): el mantenimiento y la reparación de bienes muebles están sujetos al 12 %
 * cuando la factura supera S/ 700 (R. S. 071-2018/SUNAT, anexo 3). Devuelve el monto estimado,
 * en soles enteros, o null si no corresponde. El contador confirma si aplica en cada caso.
 */
export function posibleDetraccion(
  tipo: string,
  total: number,
  lineas: { tipo: string }[],
) {
  return tipo === "factura" &&
    total > 700 &&
    lineas.some((l) => l.tipo === "servicio")
    ? Math.round(total * 0.12)
    : null;
}

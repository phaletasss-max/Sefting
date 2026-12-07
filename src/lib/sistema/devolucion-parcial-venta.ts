import { z } from "zod";

// Contrato puro: las cantidades llegan en milésimas, los importes en céntimos.
// La venta original y sus devoluciones deben leerse de BD bajo bloqueo.
// No genera documentos fiscales, reembolsos ni movimientos de stock.
const cents = z.number().int().min(0).max(999999999999);
const unidades = z.number().int().min(0).max(99999999);
const id = z.uuid();
const linea = z.object({
  id,
  venta_id: id,
  tipo: z.enum(["servicio", "repuesto"]),
  cantidad: unidades.positive(),
  base: cents,
  igv: cents,
  devuelta: unidades,
  base_devuelta: cents,
  igv_devuelto: cents,
});
const contexto = z.object({
  id,
  base: cents,
  igv: cents,
  cobrado: cents,
  reembolsado: cents,
  anulada: z.boolean(),
  lineas: z.array(linea).min(1).max(100),
});
const solicitud = z.array(z.object({
  linea_id: id,
  cantidad: unidades.positive(),
  // No inferir que un servicio o repuesto facturado implica retorno físico.
  devolver_stock: z.boolean(),
})).min(1).max(100);
const error = (mensaje: string) => ({ ok: false as const, mensaje });

// Redondeo comercial a céntimos, exacto para importes y cantidades enteras.
// Al devolver toda la línea, el acumulado coincide con el importe original.
function proporcional(importe: number, parte: number, total: number) {
  const den = BigInt(total);
  return Number((BigInt(importe) * BigInt(parte) * 2n + den) / (den * 2n));
}
export function calcularDevolucionParcial(raw: unknown, pedido: unknown) {
  const c = contexto.safeParse(raw);
  const s = solicitud.safeParse(pedido);
  if (!c.success || !s.success) return error("Revisa la venta y las cantidades.");
  const v = c.data;
  if (v.anulada) return error("La venta está anulada.");
  if (v.reembolsado > v.cobrado) return error("Los cobros no son coherentes.");
  if (v.base + v.igv > 999999999999) return error("Importe fuera de rango.");
  const originales = new Map<string, z.infer<typeof linea>>();
  let baseAnterior = 0, igvAnterior = 0;
  for (const l of v.lineas) {
    if (l.venta_id !== v.id || originales.has(l.id) || l.devuelta > l.cantidad)
      return error("Hay líneas duplicadas, ajenas o cantidades inconsistentes.");
    if (
      l.base_devuelta !== proporcional(l.base, l.devuelta, l.cantidad) ||
      l.igv_devuelto !== proporcional(l.igv, l.devuelta, l.cantidad)
    ) return error("Las devoluciones históricas no concilian con la línea.");
    originales.set(l.id, l);
    baseAnterior += l.base_devuelta;
    igvAnterior += l.igv_devuelto;
  }
  if (v.lineas.reduce((n,l)=>n+l.base,0)!==v.base ||
      v.lineas.reduce((n,l)=>n+l.igv,0)!==v.igv)
    return error("Falta un desglose autorizado de los importes originales.");
  const netoAnterior = v.base + v.igv - baseAnterior - igvAnterior;
  const cobradoNeto = v.cobrado - v.reembolsado;
  if (cobradoNeto > netoAnterior)
    return error("Existe un exceso de cobro previo pendiente de resolver.");
  let base = 0, igv = 0;
  const vistas = new Set<string>();
  const partidas = [];
  for (const x of s.data) {
    const l = originales.get(x.linea_id);
    if (!l || vistas.has(x.linea_id))
      return error("Selecciona líneas únicas de esta venta.");
    if (x.cantidad > l.cantidad - l.devuelta)
      return error("La cantidad supera lo pendiente de devolver.");
    if (x.devolver_stock && l.tipo !== "repuesto")
      return error("Un servicio no repone stock.");
    vistas.add(x.linea_id);
    const nueva = l.devuelta + x.cantidad;
    const b = proporcional(l.base,nueva,l.cantidad)-l.base_devuelta;
    const i = proporcional(l.igv,nueva,l.cantidad)-l.igv_devuelto;
    base += b;
    igv += i;
    partidas.push({
      linea_id:l.id, cantidad:x.cantidad, cantidad_restante:l.cantidad-nueva,
      base:b, igv:i, total:b+i, devolver_stock:x.devolver_stock,
    });
  }
  const total=base+igv;
  const netoNuevo=netoAnterior-total;
  const saldoAnterior=netoAnterior-cobradoNeto;
  const reembolso=Math.max(cobradoNeto-netoNuevo,0);
  const saldoNuevo=Math.max(netoNuevo-cobradoNeto,0);
  return {
    ok:true as const, partidas, base, igv, total, netoAnterior, netoNuevo,
    saldoAnterior, saldoNuevo, reembolso,
    reduccionDeuda:saldoAnterior-saldoNuevo,
    cobradoNetoPosterior:cobradoNeto-reembolso,
    // La reposición exige validar movimiento/consumo original y su costo en BD.
    requiereVerificacionStock:partidas.some(p=>p.devolver_stock),
  };
}

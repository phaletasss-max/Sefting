import { z } from "zod";
import type { Venta } from "../documentos-venta/modelo.ts";
import { payloadEmision, type Comprobante } from "./pse.ts";

// Preparación OFFLINE: no reserva correlativo, no llama al proveedor ni autoriza devolución.
// Los acumulados deben proceder de una lectura autorizada de NC anteriores, no del navegador.
const cent = z.number().int().nonnegative().max(999999999999);
const unidades = z.number().int().positive().max(99999999);
const partida = z.object({
  linea_id: z.uuid(),
  cantidad: unidades,
  base: cent,
  igv: cent,
  total: cent,
});
const entrada = z.object({
  base: cent,
  igv: cent,
  total: cent,
  partidas: z.array(partida).min(1).max(100),
});
const historial = z.array(partida).max(100);

function milesimas(cantidad: number) {
  const valor = String(cantidad);
  if (!/^\d{1,5}(?:\.\d{1,3})?$/.test(valor))
    throw Error("Cantidad original inválida.");
  const [entero, decimales = ""] = valor.split(".");
  const n = Number(entero) * 1000 + Number(decimales.padEnd(3, "0"));
  if (!unidades.safeParse(n).success)
    throw Error("Cantidad original inválida.");
  return n;
}

// Mismo redondeo comercial acumulado que calcularDevolucionParcial.
function proporcional(importe: number, parte: number, total: number) {
  const den = BigInt(total);
  return Number((BigInt(importe) * BigInt(parte) * 2n + den) / (den * 2n));
}

function fechaValida(valor: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valor)) return false;
  const fecha = new Date(valor + "T00:00:00Z");
  return Number.isFinite(fecha.getTime()) && fecha.toISOString().slice(0, 10) === valor;
}

export function prepararPayloadNcParcial(
  nota: Comprobante,
  afectado: Comprobante,
  motivo: string,
  venta: Venta,
  ids: string[],
  raw: unknown,
  acumulados: unknown,
) {
  const r = entrada.safeParse(raw);
  const h = historial.safeParse(acumulados);
  const prefijo = afectado.tipo === "factura" ? "F" : "B";
  const serie = new RegExp("^" + prefijo + "[A-Z0-9]{3}$");
  const correlativo = (n: number) => Number.isInteger(n) && n > 0 && n <= 99999999;
  if (
    !r.success || !h.success ||
    nota.tipo !== "nota_credito" ||
    !["factura", "boleta"].includes(afectado.tipo) ||
    !serie.test(nota.serie) || !serie.test(afectado.serie) ||
    !correlativo(nota.numero) || !correlativo(afectado.numero) ||
    !z.uuid().safeParse(nota.id).success || !z.uuid().safeParse(afectado.id).success ||
    nota.id === afectado.id ||
    (nota.serie === afectado.serie && nota.numero === afectado.numero) ||
    !fechaValida(nota.fecha_emision) || !fechaValida(afectado.fecha_emision) ||
    nota.fecha_emision < afectado.fecha_emision ||
    motivo.trim().length < 3 || motivo.trim().length > 240
  ) throw Error("Datos de nota parcial inválidos.");

  if (venta.numeracion !== afectado.serie + "-" + afectado.numero)
    throw Error("El comprobante no corresponde a la venta original.");
  if (
    ids.length !== venta.lineas.length || ids.length > 100 ||
    new Set(ids).size !== ids.length ||
    !ids.every(x => z.uuid().safeParse(x).success)
  ) throw Error("No hay identificación inequívoca de líneas originales.");

  const cantidades = venta.lineas.map(l => milesimas(l.cantidad));
  if (
    !Object.values(venta.totales).every(n => cent.safeParse(n).success) ||
    venta.totales.subtotal + venta.totales.igv !== venta.totales.total ||
    !venta.lineas.every(l => cent.safeParse(l.subtotal).success && cent.safeParse(l.igv).success) ||
    venta.lineas.reduce((a, l) => a + l.subtotal, 0) !== venta.totales.subtotal ||
    venta.lineas.reduce((a, l) => a + l.igv, 0) !== venta.totales.igv
  ) throw Error("El documento original no concilia.");

  // Cada registro representa el agregado por línea de NC previas confirmadas.
  const anteriores = new Map<string, z.infer<typeof partida>>();
  for (const l of h.data) {
    const i = ids.indexOf(l.linea_id), original = venta.lineas[i];
    if (
      !original || anteriores.has(l.linea_id) || original.afectacion !== "10" ||
      l.cantidad > cantidades[i] || l.base + l.igv !== l.total ||
      l.base !== proporcional(original.subtotal, l.cantidad, cantidades[i]) ||
      l.igv !== proporcional(original.igv, l.cantidad, cantidades[i])
    ) throw Error("El historial fiscal no concilia con la línea original.");
    anteriores.set(l.linea_id, l);
  }
  const previo = h.data.reduce((a, l) => a + l.total, 0);
  const p = r.data;
  if (
    !p.total || previo + p.total >= venta.totales.total ||
    p.base + p.igv !== p.total ||
    new Set(p.partidas.map(l => l.linea_id)).size !== p.partidas.length
  ) throw Error("El importe debe ser parcial y conciliado.");

  const lineas = p.partidas.map(l => {
    const i = ids.indexOf(l.linea_id), original = venta.lineas[i];
    const anterior = anteriores.get(l.linea_id);
    const nueva = (anterior?.cantidad ?? 0) + l.cantidad;
    if (
      !original || original.afectacion !== "10" || nueva > cantidades[i] ||
      !l.total || l.base + l.igv !== l.total
    ) throw Error("Línea fuera del documento original.");
    const base = proporcional(original.subtotal, nueva, cantidades[i]) - (anterior?.base ?? 0);
    const igv = proporcional(original.igv, nueva, cantidades[i]) - (anterior?.igv ?? 0);
    if (l.base !== base || l.igv !== igv)
      throw Error("El ajuste no concilia con la línea original y su acumulado.");
    return { ...original, cantidad: l.cantidad / 1000, subtotal: l.base, igv: l.igv, descuento: 0 };
  });
  if (
    lineas.reduce((a, l) => a + l.subtotal, 0) !== p.base ||
    lineas.reduce((a, l) => a + l.igv, 0) !== p.igv
  ) throw Error("El detalle no cuadra.");

  const parcial: Venta = { ...venta, lineas, totales: { subtotal: p.base, igv: p.igv, total: p.total } };
  return {
    ...payloadEmision(nota, parcial),
    total: (p.total / 100).toFixed(2),
    enviar_automaticamente_a_la_sunat: false,
    documento_que_se_modifica_tipo: afectado.tipo === "factura" ? 1 : 2,
    documento_que_se_modifica_serie: afectado.serie,
    documento_que_se_modifica_numero: afectado.numero,
    tipo_de_nota_de_credito: 7,
    observaciones: motivo.trim(),
  };
}

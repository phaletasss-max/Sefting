import { z } from "zod";

const decimal = z
  .union([z.number(), z.string().regex(/^\d+(?:\.\d+)?$/)])
  .transform(Number)
  .pipe(z.number().finite().nonnegative());
const monto = decimal.refine(
  (n) => n <= 9999999999.99 && Math.abs(n * 100 - Math.round(n * 100)) < 0.001,
);
const cantidad = decimal.refine(
  (n) =>
    n > 0 &&
    n <= 99999.999 &&
    Math.abs(n * 1000 - Math.round(n * 1000)) < 0.0001,
);
const id = z.uuid();
const linea = z
  .object({
    id,
    cotizacion_id: id,
    orden: z.number().int().positive(),
    descripcion: z.string().trim().min(1).max(240),
    unidad: z.string().trim().min(1).max(12),
    producto_id: z.string().min(1).nullable(),
    tipo: z.enum(["almacenable", "servicio"]).nullable(),
    cantidad,
    precio_unitario: monto,
    descuento: monto,
    afectacion: z.enum(["gravado", "exonerado"]),
    subtotal: monto,
    igv: monto,
    total: monto,
  })
  .refine((l) => (l.producto_id === null) === (l.tipo === null));
const cotizacion = z.object({
  id,
  visita_id: id,
  orden_id: id,
  principal_id: id.nullable(),
  codigo: z.string().regex(/^COT-\d+$/),
  version: z.number().int().positive(),
  estado: z.literal("aprobada"),
  reemplazada_por: z.null(),
  presupuesto_global: z.literal(false),
  subtotal: monto,
  igv: monto,
  total: monto,
  lineas: z.array(linea).min(1).max(100),
});
export type CotizacionAlcance = z.infer<typeof cotizacion>;
const contexto = z.object({
  visita: id,
  orden: id,
  principal: id,
  cotizaciones: z.array(cotizacion).min(1).max(20),
});
const decision = z.discriminatedUnion("estado", [
  z.object({ linea_id: id, estado: z.literal("realizada") }),
  z.object({
    linea_id: id,
    estado: z.literal("diferida"),
    motivo: z.string().trim().min(3).max(240),
  }),
]);
export type DecisionAlcance = z.infer<typeof decision>;
const cent = (n: number) => Math.round(n * 100);
const max = 999999999999;
const error = (mensaje: string) => ({ ok: false as const, mensaje });

/** Adaptador del esquema actual: la relación de la principal viene de visita y OT verificadas en servidor.
 * Nunca fabrica adicionales. Las futuras adicionales deben venir de su relación persistida, no del navegador.
 */
export function alcancePrincipal(
  raw: unknown,
  visita: string,
  orden: string,
  principal: string,
) {
  const p = z.object({ id, visita_id: id }).passthrough().safeParse(raw);
  if (!p.success || p.data.id !== principal || p.data.visita_id !== visita)
    return null;
  const c = cotizacion.safeParse({
    ...p.data,
    orden_id: orden,
    principal_id: null,
  });
  return c.success ? c.data : null;
}

/** Contrato de cálculo previo, NO comprobante ni autorización de escritura.
 * Se incluyen únicamente líneas completas confirmadas, sin redistribuir descuentos ni inferir ejecución.
 * Para cantidades parciales se requiere desglose comercial autorizado antes de consolidar.
 */
export function consolidarAlcance(raw: unknown, decisiones: unknown) {
  const c = contexto.safeParse(raw),
    d = z.array(decision).max(2000).safeParse(decisiones);
  if (!c.success || !d.success)
    return error(
      "No se pudieron verificar las cotizaciones o las decisiones por línea.",
    );
  const { visita, orden, principal, cotizaciones } = c.data;
  const cuotas = new Set<string>(),
    lineas = new Map<string, z.infer<typeof linea>>();
  const codigos = new Set<string>();
  const primarias = cotizaciones.filter(
    (q) => q.id === principal && q.principal_id === null,
  );
  if (primarias.length !== 1)
    return error("Falta la cotización principal autorizada.");
  for (const q of cotizaciones) {
    if (
      q.visita_id !== visita ||
      q.orden_id !== orden ||
      cuotas.has(q.id) ||
      codigos.has(q.codigo) ||
      q.principal_id !== (q.id === principal ? null : principal)
    )
      return error("Hay una cotización duplicada o ajena a la orden.");
    cuotas.add(q.id);
    codigos.add(q.codigo);
    const posiciones = new Set<number>();
    for (const l of q.lineas) {
      if (
        l.cotizacion_id !== q.id ||
        lineas.has(l.id) ||
        posiciones.has(l.orden) ||
        cent(l.subtotal) + cent(l.igv) !== cent(l.total) ||
        (l.afectacion === "exonerado" && cent(l.igv) !== 0)
      )
        return error("Las líneas de la cotización no son coherentes.");
      posiciones.add(l.orden);
      lineas.set(l.id, l);
    }
    for (const k of ["subtotal", "igv", "total"] as const)
      if (q.lineas.reduce((s, l) => s + cent(l[k]), 0) !== cent(q[k]))
        return error("Los importes no coinciden con la cotización aprobada.");
  }
  const decisionesPorId = new Map<string, DecisionAlcance>();
  for (const x of d.data) {
    if (!lineas.has(x.linea_id) || decisionesPorId.has(x.linea_id))
      return error("Hay una decisión duplicada o de otra cotización.");
    decisionesPorId.set(x.linea_id, x);
  }
  if (decisionesPorId.size !== lineas.size)
    return error("Confirma el resultado de cada línea autorizada.");
  const realizadas = [],
    diferidas = [];
  let subtotal = 0,
    igv = 0,
    total = 0,
    descuento = 0;
  for (const q of [...cotizaciones].sort((a, b) =>
    a.id === b.id
      ? 0
      : a.id === principal
        ? -1
        : b.id === principal
          ? 1
          : a.codigo.localeCompare(b.codigo, "en", { numeric: true }),
  )) {
    for (const l of [...q.lineas].sort((a, b) => a.orden - b.orden)) {
      const x = decisionesPorId.get(l.id)!;
      if (x.estado === "diferida") {
        diferidas.push({
          cotizacion_id: q.id,
          linea_id: l.id,
          motivo: x.motivo,
          descripcion: l.descripcion,
          cantidad: l.cantidad,
          unidad: l.unidad,
        });
        continue;
      }
      realizadas.push({ ...l, version: q.version, codigo: q.codigo });
      subtotal += cent(l.subtotal);
      igv += cent(l.igv);
      total += cent(l.total);
      descuento += cent(l.descuento);
    }
  }
  if ([subtotal, igv, total, descuento].some((n) => n > max))
    return error("El alcance consolidado supera el límite de importes.");
  return {
    ok: true as const,
    realizadas,
    diferidas,
    subtotal: subtotal / 100,
    igv: igv / 100,
    total: total / 100,
    descuento: descuento / 100,
    convertible: realizadas.length > 0 && total > 0,
  };
}

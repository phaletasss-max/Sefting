import { documentPdf } from "./pdf.ts";
type Cierre = {
  id: string;
  operador: string;
  abierta: string;
  cerrada: string;
  apertura: number;
  cobros_efectivo: number;
  cobros_otros_medios: number;
  ingresos_efectivo: number;
  retiros_efectivo: number;
  efectivo_esperado: number;
  efectivo_contado: number;
  diferencia: number;
  /** Cobros por medio (PT-10.4); opcionales para cierres impresos sin ese detalle. */
  medios?: { medio: string; importe: number }[];
  /** Detalle del arqueo (PT-10.1); vacío en cierres anteriores al conteo por denominación. */
  denominaciones?: {
    denominacion: number;
    cantidad: number;
    importe: number;
  }[];
  explicacion?: string | null;
};
export async function renderArqueo(
  c: Cierre,
  empresa: { nombre: string; ruc: string },
  logo: Uint8Array,
) {
  const sol = (n: number) => "S/ " + n.toFixed(2),
    fecha = (s: string) =>
      new Intl.DateTimeFormat("es-PE", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: "America/Lima",
      }).format(new Date(s));
  return documentPdf(
    "Arqueo y cierre de caja",
    [
      "Turno: " + c.id,
      "Operador: " + c.operador,
      "Apertura: " + fecha(c.abierta),
      "Cierre: " + fecha(c.cerrada),
      "Fondo inicial: " + sol(c.apertura),
      "Cobros en efectivo: " + sol(c.cobros_efectivo),
      "Otros cobros (no efectivo): " + sol(c.cobros_otros_medios),
      ...(c.medios ?? []).map((m) => "   " + m.medio + ": " + sol(m.importe)),
      "Ingresos de efectivo: " + sol(c.ingresos_efectivo),
      "Retiros de efectivo: " + sol(c.retiros_efectivo),
      "Efectivo esperado al cierre: " + sol(c.efectivo_esperado),
      "Efectivo contado: " + sol(c.efectivo_contado),
      (c.diferencia < 0
        ? "Faltante"
        : c.diferencia > 0
          ? "Sobrante"
          : "Diferencia") +
        ": " +
        sol(Math.abs(c.diferencia)),
      ...(c.explicacion
        ? ["Explicación de la diferencia: " + c.explicacion]
        : []),
      ...(c.denominaciones?.length
        ? [
            "Arqueo por denominación:",
            ...c.denominaciones
              .filter((d) => d.cantidad > 0)
              .map(
                (d) =>
                  "   " +
                  sol(d.denominacion) +
                  " x " +
                  d.cantidad +
                  " = " +
                  sol(d.importe),
              ),
            "   Total contado: " + sol(c.efectivo_contado),
          ]
        : ["Cierre registrado sin conteo por denominación."]),
      "Firma del responsable: __________________________",
    ],
    logo,
    empresa,
  );
}

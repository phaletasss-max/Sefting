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
    "Resumen de cierre de caja",
    [
      empresa.nombre + " | RUC: " + empresa.ruc,
      "Turno: " + c.id,
      "Operador: " + c.operador,
      "Apertura: " + fecha(c.abierta),
      "Cierre: " + fecha(c.cerrada),
      "Fondo inicial: " + sol(c.apertura),
      "Cobros en efectivo: " + sol(c.cobros_efectivo),
      "Otros cobros (no efectivo): " + sol(c.cobros_otros_medios),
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
      "Resumen del registro existente. El detalle por denominación y la explicación no se almacenan todavía.",
      "Firma del responsable: __________________________",
    ],
    logo,
  );
}

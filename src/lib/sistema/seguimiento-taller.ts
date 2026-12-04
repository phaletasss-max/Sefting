/** Proyección de solo lectura de fechas registradas. No reconstruye eventos inexistentes. */
const formato = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function diasTaller(inicio: string, fin: string) {
  const a = new Date(inicio),
    b = new Date(fin);
  if (!Number.isFinite(a.getTime()) || !Number.isFinite(b.getTime()) || b < a)
    return null;
  return (
    (Date.parse(formato.format(b) + "T00:00:00Z") -
      Date.parse(formato.format(a) + "T00:00:00Z")) /
    86400000
  );
}
type Evento = { clave: string; titulo: string; fecha: string };
export function hitosTaller(d: {
  ingreso: string;
  salida?: string | null;
  cotizacion?: string | null;
  orden?: string | null;
  finalizada?: string | null;
  venta?: string | null;
  actas?: { tipo: string; registrada: string }[];
}) {
  const r: Evento[] = [];
  function agregar(clave: string, titulo: string, fecha?: string | null) {
    if (fecha && Number.isFinite(Date.parse(fecha)))
      r.push({ clave, titulo, fecha });
  }
  agregar("visita", "Visita registrada", d.ingreso);
  agregar("cotizacion", "Cotización registrada", d.cotizacion);
  agregar("orden", "Orden registrada", d.orden);
  agregar("finalizada", "Orden finalizada", d.finalizada);
  agregar("venta", "Venta vigente registrada", d.venta);
  for (const a of d.actas ?? []) {
    if (a.tipo === "ingreso" || a.tipo === "salida")
      agregar(
        "acta-" + a.tipo,
        a.tipo === "ingreso"
          ? "Acta de ingreso registrada"
          : "Acta de conformidad registrada",
        a.registrada,
      );
  }
  agregar("salida", "Salida registrada", d.salida);
  return r.sort(
    (a, b) =>
      Date.parse(a.fecha) - Date.parse(b.fecha) ||
      a.clave.localeCompare(b.clave),
  );
}

import { z } from "zod";
import type { Hoja } from "./xlsx.ts";

const fechaLima = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
export function hoyLima(ahora = new Date()) {
  return fechaLima.format(ahora);
}
export function filtrosSeguimiento(
  anio: number,
  mes?: string | null,
  vendedor?: string | null,
  ahora = new Date(),
) {
  const hoy = hoyLima(ahora);
  const defecto =
    Number(hoy.slice(0, 4)) === anio ? Number(hoy.slice(5, 7)) : 12;
  const m = mes && /^(0?[1-9]|1[0-2])$/.test(mes) ? Number(mes) : defecto;
  const inicio = String(anio) + "-" + String(m).padStart(2, "0") + "-01";
  const fin = new Date(Date.UTC(anio, m, 1)).toISOString().slice(0, 10);
  return {
    anio,
    mes: m,
    vendedor: z.uuid().safeParse(vendedor).data ?? "",
    inicio,
    fin,
    hoy,
  };
}
const fechaHora = z.string().refine((v) => Number.isFinite(Date.parse(v)));
export const filaSeguimiento = z.object({
  id: z.uuid(),
  vendedor_id: z.uuid().nullable(),
  estado: z.enum([
    "borrador",
    "enviada",
    "aprobada",
    "rechazada",
    "vencida",
    "convertida",
  ]),
  enviada_en: fechaHora,
  aprobada_en: fechaHora.nullable(),
  rechazada: fechaHora.nullable(),
  vence: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  reemplazada_por: z.uuid().nullable(),
});
export type FilaSeguimiento = z.infer<typeof filaSeguimiento>;
export type FiltroSeguimiento = ReturnType<typeof filtrosSeguimiento>;
export function calcularSeguimiento(filas: FilaSeguimiento[], hoy: string) {
  const limite = new Date(hoy + "T00:00:00Z");
  limite.setUTCDate(limite.getUTCDate() + 3);
  const hasta = limite.toISOString().slice(0, 10);
  let aprobadas = 0,
    rechazadas = 0,
    porVencer = 0,
    reemplazadas = 0,
    respuestas = 0,
    horas = 0;
  for (const f of filas) {
    if (f.aprobada_en) aprobadas++;
    if (f.rechazada) rechazadas++;
    if (f.reemplazada_por) reemplazadas++;
    const respuesta = f.aprobada_en ?? f.rechazada;
    if (respuesta) {
      const duracion =
        (Date.parse(respuesta) - Date.parse(f.enviada_en)) / 3600000;
      if (duracion >= 0) {
        respuestas++;
        horas += duracion;
      }
    }
    if (
      f.estado === "enviada" &&
      !f.reemplazada_por &&
      f.vence >= hoy &&
      f.vence <= hasta
    )
      porVencer++;
  }
  return {
    enviadas: filas.length,
    aprobadas,
    rechazadas,
    reemplazadas,
    porVencer,
    respuestas,
    tasa: filas.length ? aprobadas / filas.length : null,
    horasPromedio: respuestas ? horas / respuestas : null,
  };
}
export function hojaSeguimiento(
  filtro: FiltroSeguimiento,
  filas: FilaSeguimiento[],
  vendedores: Map<string, string>,
): Hoja {
  const grupos = new Map<string, FilaSeguimiento[]>();
  for (const f of filas) {
    const k = f.vendedor_id ?? "";
    const g = grupos.get(k) ?? [];
    g.push(f);
    grupos.set(k, g);
  }
  const valores = (nombre: string, datos: FilaSeguimiento[]) => {
    const m = calcularSeguimiento(datos, filtro.hoy);
    return [
      nombre,
      m.enviadas,
      m.aprobadas,
      m.rechazadas,
      m.reemplazadas,
      m.tasa === null ? null : Math.round(m.tasa * 10000) / 100,
      m.horasPromedio === null ? null : Math.round(m.horasPromedio * 100) / 100,
      m.respuestas,
      m.porVencer,
    ];
  };
  return {
    nombre: "Cotizaciones",
    anchos: [36, 14, 14, 14, 16, 18, 20, 14, 16],
    filas: [
      ["Mes de envío (Lima)", filtro.inicio.slice(0, 7)],
      ["Corte de consulta", filtro.hoy],
      [
        "Vendedor",
        filtro.vendedor
          ? (vendedores.get(filtro.vendedor) ?? "No disponible")
          : "Todos",
      ],
      [
        "Cada versión enviada cuenta una vez; se excluyen presupuestos globales históricos.",
      ],
      [
        "Aprobaciones actuales / versiones enviadas; horas de respuesta para aprobadas y rechazadas.",
      ],
      [
        "Por vencer: enviadas no reemplazadas que vencen hoy o en los próximos 3 días.",
      ],
      [
        "Vendedor",
        "Enviadas",
        "Aprobadas",
        "Rechazadas",
        "Reemplazadas",
        "Aprobación (%)",
        "Respuesta (horas)",
        "Respuestas",
        "Por vencer",
      ],
      valores("Total", filas),
      ...[...grupos].map(([id, g]) =>
        valores(
          id
            ? (vendedores.get(id) ?? "Vendedor no disponible")
            : "Sin vendedor",
          g,
        ),
      ),
    ],
  };
}

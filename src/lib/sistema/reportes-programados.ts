/**
 * Reportes que se envían solos (PT-35.3 a 35.5 y 36.3), sin dependencias de Next: qué se puede
 * programar, cómo se arma cada correo y el recorrido que hace la tarea diaria.
 */
import { z } from "zod";
import {
  balanceComprobacion,
  estadosFinancieros,
  hojasContables,
  libroDiario,
} from "./contabilidad.ts";
import { conectarCorreo, enviarCorreo } from "./correo-cotizacion.ts";
import type { ConfigCorreo } from "./correo-cotizacion.ts";
import { reporteCuadra, respuestaCxc } from "./cxc.ts";
import { nombrePeriodo } from "./regimen.ts";
import {
  hojasRegistroCompras,
  hojasRegistroVentas,
  registroCompras,
  registroVentas,
} from "./registros-tributarios.ts";
import {
  hojasCxc,
  hojasCxp,
  reporteCxp,
  reporteCxpCuadra,
} from "./reportes-finanzas.ts";
import { hojasInventario, reporteInventario } from "./reportes-inventario.ts";
import { hojasReporteVentas, reporteVentas } from "./reportes-ventas.ts";
import { crearXlsx, type Hoja } from "./xlsx.ts";

export const frecuencias = {
  diaria: "Todos los días",
  semanal: "Cada semana, desde el lunes",
  mensual: "Cada mes, desde el día 1",
  cierre: "Al cerrar el mes en Contabilidad",
} as const;
export type Frecuencia = keyof typeof frecuencias;

export const reportesProgramables = {
  resumen_diario: {
    titulo: "Resumen del día",
    detalle:
      "Ventas y cobros de ayer, y lo que está pendiente. No llega si no hay nada que informar.",
    frecuencias: ["diaria"],
  },
  cxc: {
    titulo: "Cuentas por cobrar",
    detalle: "Saldos por cliente y ventas pendientes al día del envío.",
    frecuencias: ["semanal", "diaria", "mensual"],
  },
  cxp: {
    titulo: "Cuentas por pagar",
    detalle: "Deudas con proveedores y sus vencimientos al día del envío.",
    frecuencias: ["semanal", "diaria", "mensual"],
  },
  ventas: {
    titulo: "Ventas del mes anterior",
    detalle: "Ventas por cliente y por servicio o repuesto.",
    frecuencias: ["mensual"],
  },
  inventario: {
    titulo: "Inventario del mes anterior",
    detalle: "Rotación de repuestos y stock crítico.",
    frecuencias: ["mensual"],
  },
  registros: {
    titulo: "Registros de ventas y compras",
    detalle: "Los dos registros tributarios del mes anterior.",
    frecuencias: ["mensual"],
  },
  contador: {
    titulo: "Paquete del contador",
    detalle:
      "Estados financieros, libro diario y registros del mes que se cerró.",
    frecuencias: ["cierre"],
  },
} as const satisfies Record<
  string,
  { titulo: string; detalle: string; frecuencias: readonly Frecuencia[] }
>;
export type ReporteProgramable = keyof typeof reportesProgramables;
const claves = Object.keys(reportesProgramables) as [
  ReporteProgramable,
  ...ReporteProgramable[],
];

export const nuevoPrograma = z
  .object({
    id: z.uuid(),
    /** «reporte:frecuencia», una sola lista en la pantalla. */
    programa: z.string(),
    destinatario: z
      .string()
      .trim()
      .toLowerCase()
      .pipe(z.email("Escribe un correo válido.").max(120)),
    confirmacion: z.literal("1", {
      error: "Confirma que esa persona puede ver esta información.",
    }),
  })
  .transform((d, ctx) => {
    const [reporte, frecuencia] = d.programa.split(":");
    const r = Object.hasOwn(reportesProgramables, reporte)
      ? reportesProgramables[reporte as ReporteProgramable]
      : null;
    if (!r || !(r.frecuencias as readonly string[]).includes(frecuencia)) {
      ctx.addIssue({ code: "custom", message: "Elige un reporte." });
      return z.NEVER;
    }
    return { id: d.id, destinatario: d.destinatario, reporte, frecuencia };
  });

export const estadosEnvio: Record<string, string> = {
  reservado: "Sin confirmar",
  enviado: "Enviado",
  omitido: "Sin novedades",
  incierto: "Sin confirmar",
  fallido: "No se envió",
};

/** «2026-11» → noviembre de 2026; «2026-11#2» → noviembre de 2026 (versión 2). */
export function nombrePeriodoEnvio(periodo: string) {
  const [base, version] = periodo.split("#");
  if (/^\d{4}-\d{2}-\d{2}$/.test(base))
    return base.split("-").reverse().join("/");
  return nombrePeriodo(base) + (version ? ` (versión ${version})` : "");
}

const n = z.coerce.number();
const resumenDiario = z.object({
  fecha: z.string(),
  ventas: n,
  ventas_total: n,
  cobros_total: n,
  cajas_abiertas: n,
  pagos_vencidos: n,
  cobros_atrasados: n,
  stock_critico: n,
  cotizaciones_por_vencer: n,
});
const soles = (v: number) =>
  "S/ " +
  v.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

function textoResumen(d: z.infer<typeof resumenDiario>) {
  const pendientes = [
    d.cajas_abiertas &&
      `Cajas sin cerrar de días anteriores: ${d.cajas_abiertas}`,
    d.pagos_vencidos && `Pagos vencidos: ${soles(d.pagos_vencidos)}`,
    d.cobros_atrasados &&
      `Por cobrar con más de 30 días: ${soles(d.cobros_atrasados)}`,
    d.stock_critico && `Repuestos bajo el mínimo: ${d.stock_critico}`,
    d.cotizaciones_por_vencer &&
      `Cotizaciones por vencer: ${d.cotizaciones_por_vencer}`,
  ].filter(Boolean);
  if (!d.ventas && !d.cobros_total && !pendientes.length) return null;
  return [
    `Resumen del ${d.fecha.split("-").reverse().join("/")}`,
    "",
    `Ventas: ${d.ventas} por ${soles(d.ventas_total)}`,
    `Cobros recibidos: ${soles(d.cobros_total)}`,
    "",
    pendientes.length ? "Pendiente hoy:" : "Sin pendientes.",
    ...pendientes.map((p) => `- ${p}`),
  ].join("\n");
}

export type CorreoReporte = {
  asunto: string;
  texto: string;
  hojas: Hoja[] | null;
};

/** Correo listo; `omitir` si no hay nada que informar; `null` si los datos no son válidos. */
export function armarReporte(
  reporte: string,
  periodo: string,
  datos: unknown,
): CorreoReporte | "omitir" | null {
  if (!Object.hasOwn(reportesProgramables, reporte)) return null;
  const titulo = reportesProgramables[reporte as ReporteProgramable].titulo;
  const asunto = `${titulo.replace(" del mes anterior", "")} · ${nombrePeriodoEnvio(periodo)}`;
  if (reporte === "resumen_diario") {
    const r = resumenDiario.safeParse(datos);
    if (!r.success) return null;
    const texto = textoResumen(r.data);
    return texto ? { asunto, texto, hojas: null } : "omitir";
  }
  const hojas = hojasDe(reporte as ReporteProgramable, datos);
  return (
    hojas && {
      asunto,
      texto: `Adjuntamos: ${asunto}.\n\nEl sistema lo preparó y envió solo. No hace falta responder.`,
      hojas,
    }
  );
}

function hojasDe(reporte: ReporteProgramable, datos: unknown): Hoja[] | null {
  if (reporte === "cxc") {
    const r = respuestaCxc.safeParse(datos);
    // Con más ventas que el límite del archivo, se descarga con filtros desde la pantalla.
    return r.success &&
      reporteCuadra(r.data) &&
      r.data.cantidad <= r.data.ventas.length
      ? hojasCxc(r.data)
      : null;
  }
  if (reporte === "cxp") {
    const r = reporteCxp.safeParse(datos);
    return r.success && reporteCxpCuadra(r.data) ? hojasCxp(r.data) : null;
  }
  if (reporte === "ventas") {
    const r = reporteVentas.safeParse(datos);
    return r.success ? hojasReporteVentas(r.data) : null;
  }
  if (reporte === "inventario") {
    const r = reporteInventario.safeParse(datos);
    return r.success ? hojasInventario(r.data) : null;
  }
  const registros = z.object({
    ventas: registroVentas,
    compras: registroCompras,
  });
  if (reporte === "registros") {
    const r = registros.safeParse(datos);
    return r.success
      ? [
          ...hojasRegistroVentas(r.data.ventas),
          ...hojasRegistroCompras(r.data.compras),
        ]
      : null;
  }
  const r = registros
    .extend({
      diario: libroDiario,
      balance: balanceComprobacion,
      estados: estadosFinancieros,
    })
    .safeParse(datos);
  return r.success
    ? [
        ...hojasContables(r.data.diario, r.data.balance, r.data.estados),
        ...hojasRegistroVentas(r.data.ventas),
        ...hojasRegistroCompras(r.data.compras),
      ]
    : null;
}

export type ResultadoReportes = {
  estado: "listo" | "sin_activar" | "sin_correo" | "error";
  enviados: number;
  omitidos: number;
  fallidos: number;
  inciertos: number;
};
type Rpc = {
  rpc: (
    nombre: string,
    args?: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;
};
const pendientes = z.array(
  z.object({
    programa: z.uuid(),
    reporte: z.enum(claves),
    periodo: z.string(),
    destinatario: z.string(),
  }),
);

/** Envía lo que toca hoy. Usa la clave de servicio: solo la tarea diaria o un administrador. */
export async function enviarReportesPendientes(
  db: Rpc,
  config: ConfigCorreo | null,
  transporte: typeof fetch = fetch,
): Promise<ResultadoReportes> {
  const r: ResultadoReportes = {
    estado: "listo",
    enviados: 0,
    omitidos: 0,
    fallidos: 0,
    inciertos: 0,
  };
  const cola = await db.rpc("reportes_por_enviar_servicio");
  if (cola.error)
    return {
      ...r,
      estado: ["PGRST202", "42883"].includes(cola.error.code ?? "")
        ? "sin_activar"
        : "error",
    };
  const lista = pendientes.safeParse(cola.data);
  if (!lista.success) return { ...r, estado: "error" };
  if (!lista.data.length) return r;
  // Sin conexión no se reserva nada: mañana se vuelve a intentar completo.
  const conexion =
    config && config.modo !== "simulado"
      ? await conectarCorreo(config, transporte)
      : null;
  if (!conexion) return { ...r, estado: "sin_correo" };
  for (const p of lista.data) {
    const reserva = await db.rpc("reservar_reporte_servicio", {
      p_programa: p.programa,
      p_periodo: p.periodo,
    });
    const id = z.uuid().safeParse(reserva.data);
    if (reserva.error || !id.success) continue; // Otra ejecución lo tomó.
    const cerrar = (estado: string, proveedor: string | null, detalle = "") =>
      db.rpc("resolver_reporte_servicio", {
        p_envio: id.data,
        p_estado: estado,
        p_proveedor: proveedor,
        p_detalle: detalle || null,
      });
    const datos = await db.rpc("datos_reporte_servicio", { p_envio: id.data });
    const correo = datos.error
      ? null
      : armarReporte(p.reporte, p.periodo, datos.data);
    if (correo === "omitir") {
      await cerrar("omitido", null);
      r.omitidos++;
      continue;
    }
    const excel = correo?.hojas ? crearXlsx(correo.hojas) : null;
    if (!correo || (excel && excel.length > 5 * 1024 * 1024)) {
      await cerrar(
        "fallido",
        null,
        correo
          ? "El archivo supera 5 MB: descárgalo desde Reportes."
          : "No se pudieron preparar los datos.",
      );
      r.fallidos++;
      continue;
    }
    const proveedor = await enviarCorreo(
      conexion,
      {
        id: id.data,
        clase: "reporte",
        to: p.destinatario,
        asunto: correo.asunto,
        text: correo.texto,
        adjunto: excel
          ? {
              nombre: `${p.reporte}-${p.periodo.replace("#", "-v")}.xlsx`,
              tipo: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
              datos: excel,
            }
          : undefined,
      },
      transporte,
    );
    const fin = await cerrar(
      proveedor ? "enviado" : "incierto",
      proveedor,
      proveedor ? "" : "Revisa la carpeta Enviados antes de repetirlo.",
    );
    if (proveedor && !fin.error) r.enviados++;
    else r.inciertos++;
  }
  return r;
}

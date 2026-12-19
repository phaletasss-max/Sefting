import { aplicarBusqueda } from "./busqueda.ts";
import { z } from "zod";

export const estadosCotizacion = {
  borrador: "Borrador",
  enviada: "Enviada",
  aprobada: "Aprobada",
  rechazada: "Rechazada",
  vencida: "Vencida",
  convertida: "Convertida",
} as const;

export const origenesCotizacion = {
  taller: "Taller",
  mostrador: "Mostrador",
} as const;

export const mediosAprobacionCotizacion = {
  firma: "Firma",
  whatsapp: "WhatsApp",
  correo: "Correo",
  llamada: "Llamada",
} as const;

export const textosEdicionCotizacion = {
  borrador: { titulo: "Editar borrador", guardar: "Guardar cambios" },
  version: { titulo: "Crear nueva versión", guardar: "Guardar nueva versión" },
  renovacion: { titulo: "Renovar cotización", guardar: "Guardar renovación" },
} as const;

export type ModoEdicionCotizacion = keyof typeof textosEdicionCotizacion;

export function modoEdicionCotizacion(cotizacion: {
  estado: string;
  presupuesto_global: boolean;
  reemplazada_por: string | null;
}): ModoEdicionCotizacion | null {
  if (cotizacion.presupuesto_global || cotizacion.reemplazada_por) return null;
  if (cotizacion.estado === "borrador") return "borrador";
  if (cotizacion.estado === "enviada") return "version";
  if (cotizacion.estado === "vencida") return "renovacion";
  return null;
}

export function puedeGestionarCotizaciones(rol: string) {
  return rol === "admin" || rol === "vendedor";
}

export const fechaVigenciaCotizacion = new Intl.DateTimeFormat("es-PE", {
  dateStyle: "medium",
  timeZone: "UTC",
});

const tipoProducto = z.enum(["almacenable", "servicio"]);
const afectacion = z.enum(["gravado", "exonerado"]);
const lineaEditable = z.object({
  producto_id: z.string().nullable(),
  tipo: tipoProducto.nullable(),
  descripcion: z.string(),
  unidad: z.string(),
  cantidad: z.string(),
  precio: z.string(),
  descuento: z.string(),
  afectacion,
});

export type LineaBorrador = z.infer<typeof lineaEditable>;

export const lineaVacia = (): LineaBorrador => ({
  producto_id: null,
  tipo: null,
  descripcion: "",
  unidad: "NIU",
  cantidad: "1",
  precio: "",
  descuento: "0",
  afectacion: "gravado",
});

const lineasEditables = z.array(lineaEditable).min(1).max(100);

export function leerLineasCotizacion(raw: FormDataEntryValue | null) {
  if (typeof raw !== "string" || raw.length > 100_000) return null;
  try {
    return lineasEditables.safeParse(JSON.parse(raw)).data ?? null;
  } catch {
    return null;
  }
}

const idOpcional = z.preprocess(
  (valor) => (valor === "" || valor === null ? null : valor),
  z.uuid({ error: "Selecciona una visita o un cliente válido." }).nullable(),
);

function decimal(patron: RegExp, mensaje: string) {
  return z
    .string()
    .trim()
    .transform((valor) => valor.replace(",", "."))
    .pipe(z.string().regex(patron, mensaje));
}

const monto = /^\d{1,10}(?:\.\d{1,2})?$/;
const errorVigencia = "Indica una vigencia de 1 a 365 días.";
const errorLineas = "Añade entre 1 y 100 líneas de cotización.";
const linea = lineaEditable
  .extend({
    producto_id: z
      .string()
      .min(1, "Selecciona un artículo válido del catálogo.")
      .max(250, "Selecciona un artículo válido del catálogo.")
      .nullable(),
    descripcion: z
      .string()
      .trim()
      .min(1, "Escribe la descripción.")
      .max(240, "La descripción admite hasta 240 caracteres."),
    unidad: z
      .string()
      .trim()
      .min(1, "Indica la unidad.")
      .max(12, "La unidad admite hasta 12 caracteres."),
    cantidad: decimal(
      /^\d{1,5}(?:\.\d{1,3})?$/,
      "Indica una cantidad con hasta cinco enteros y tres decimales.",
    ).refine(
      (valor) => /[1-9]/.test(valor),
      "La cantidad debe ser mayor a cero.",
    ),
    precio: decimal(monto, "Indica un precio con hasta dos decimales."),
    descuento: decimal(monto, "Indica un descuento con hasta dos decimales."),
  })
  .refine(
    ({ producto_id, tipo }) => (producto_id === null) === (tipo === null),
    "Selecciona el artículo del catálogo o convierte la línea en una línea libre.",
  );

const solicitud = z.uuid({
  error: "Vuelve a abrir el formulario de cotización.",
});
const contenidoEditable = {
  vigencia: z.coerce
    .number({ error: errorVigencia })
    .int(errorVigencia)
    .min(1, errorVigencia)
    .max(365, errorVigencia),
  condiciones: z
    .string()
    .trim()
    .max(1000, "Las condiciones admiten hasta 1000 caracteres."),
  garantia: z
    .string()
    .trim()
    .max(500, "La garantía admite hasta 500 caracteres."),
  lineas: z
    .array(linea, { error: errorLineas })
    .min(1, errorLineas)
    .max(100, errorLineas),
};

export const formularioCotizacion = z
  .object({
    id: solicitud,
    visita: idOpcional,
    cliente: idOpcional,
    cliente_libre: z
      .string()
      .trim()
      .max(120, "El nombre del cliente admite hasta 120 caracteres.")
      .refine(
        (nombre) => !nombre || nombre.length >= 2,
        "Escribe al menos dos caracteres en el nombre del cliente.",
      ),
    ...contenidoEditable,
  })
  .refine(
    ({ visita, cliente, cliente_libre }) =>
      visita
        ? !cliente && !cliente_libre
        : Boolean(cliente) !== Boolean(cliente_libre),
    {
      path: ["cliente"],
      error:
        "Selecciona un cliente registrado o escribe el nombre para Clientes varios.",
    },
  );

export const formularioEdicionCotizacion = z.object({
  id: solicitud,
  solicitud,
  revision: z.coerce
    .number()
    .int()
    .min(1, "Vuelve a abrir la versión de la cotización."),
  ...contenidoEditable,
});

export const formularioTransicionCotizacion = z.discriminatedUnion(
  "accion",
  [
    z.object({ id: solicitud, accion: z.literal("enviar") }),
    z.object({
      id: solicitud,
      accion: z.literal("aprobar"),
      nombre: z
        .string()
        .trim()
        .min(2, "Indica quién aprobó la cotización.")
        .max(120, "El nombre admite hasta 120 caracteres."),
      medio: z.enum(["firma", "whatsapp", "correo", "llamada"], {
        error: "Selecciona el medio de aprobación.",
      }),
    }),
    z.object({
      id: solicitud,
      accion: z.literal("rechazar"),
      motivo: z
        .string()
        .trim()
        .min(3, "Escribe el motivo del rechazo.")
        .max(240, "El motivo admite hasta 240 caracteres."),
    }),
  ],
  { error: "Selecciona una acción válida." },
);

export type AccionCotizacion = z.infer<
  typeof formularioTransicionCotizacion
>["accion"];
export type EstadoTransicionCotizacion = {
  error: string;
  valores: { nombre: string; medio: string; motivo: string };
};

export type CotizacionParaEditar = {
  id: string;
  revision: number;
  modo: ModoEdicionCotizacion;
  origen: keyof typeof origenesCotizacion;
  visita: string | null;
  cliente: string;
  placa: string | null;
  vigencia: string;
  condiciones: string;
  garantia: string;
  lineas: LineaBorrador[];
};

export type ClienteCotizacion = { id: string; nombre: string };
export type ResultadoClientesCotizacion = {
  clientes: (ClienteCotizacion & { documento: string | null })[];
  aviso: string;
};

export type EstadoBorradorCotizacion = {
  error: string;
  valores: {
    solicitud: string | null;
    cliente: ClienteCotizacion | null;
    clienteLibre: string;
    vigencia: string;
    condiciones: string;
    garantia: string;
    lineas: LineaBorrador[] | null;
  } | null;
};

const estadoFiltro = z.enum(Object.keys(estadosCotizacion));
const vendedorFiltro = z.uuid().toLowerCase();

export function filtrosCotizaciones(
  q: Record<string, string | string[] | undefined>,
) {
  const leer = (k: string) =>
    typeof q[k] === "string" ? (q[k] as string) : "";
  const fecha = (k: string) => {
    const v = leer(k);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "";
    const d = new Date(v + "T00:00:00Z");
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === v
      ? v
      : "";
  };
  const desde = fecha("desde"),
    hasta = fecha("hasta"),
    fin = hasta ? new Date(hasta + "T00:00:00Z") : null;
  if (fin) fin.setUTCDate(fin.getUTCDate() + 1);
  const e = leer("estado"),
    c = leer("columnas"),
    p = Number(leer("pagina"));
  const porVencer = leer("porVencer") === "1";
  const estado = e === "vigente" ? e : (estadoFiltro.safeParse(e).data ?? "");
  return {
    buscar: leer("buscar")
      .trim()
      .slice(0, 80)
      .replace(/[%_\\]/g, " "),
    estado: porVencer ? "" : estado,
    vendedor: vendedorFiltro.safeParse(leer("vendedor")).data ?? "",
    porVencer,
    desde,
    hasta,
    hastaExclusiva: fin?.toISOString().slice(0, 10) ?? "",
    rangoInvalido: !!(desde && hasta && desde > hasta),
    orden: leer("orden") === "asc" ? "asc" : "desc",
    columnas: c === "compacta" || c === "importes" ? c : "todas",
    pagina: Number.isSafeInteger(p) && p >= 1 && p <= 100000 ? p : 1,
  };
}

type ConsultaCotizaciones = {
  eq: (columna: string, valor: unknown) => ConsultaCotizaciones;
  neq: (columna: string, valor: string) => ConsultaCotizaciones;
  gte: (columna: string, valor: string) => ConsultaCotizaciones;
  lt: (columna: string, valor: string) => ConsultaCotizaciones;
};

/** Los mismos filtros en la pantalla y en la exportación a Excel (PT-14.6). */
export function aplicarFiltrosCotizaciones<T>(
  consulta: T,
  f: ReturnType<typeof filtrosCotizaciones>,
): T {
  let q = aplicarBusqueda(
    consulta,
    f.buscar,
  ) as unknown as ConsultaCotizaciones;
  if (f.estado === "vigente") q = q.neq("estado", "rechazada");
  else if (f.estado) q = q.eq("estado", f.estado);
  if (f.vendedor) q = q.eq("vendedor_id", f.vendedor);
  if (f.porVencer) q = q.eq("por_vencer", true);
  if (f.desde) q = q.gte("creada", f.desde + "T00:00:00-05:00");
  if (f.hasta) q = q.lt("creada", f.hastaExclusiva + "T00:00:00-05:00");
  return q as unknown as T;
}

export function rangoCotizaciones(pagina: number) {
  return { inicio: (pagina - 1) * 25, fin: pagina * 25 - 1 };
}

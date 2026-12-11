import { z } from "zod";
import { validarDanos, type DanoVehiculo } from "./danos-vehiculo.ts";

/** Puntos que se revisan al recibir y al entregar un vehículo (mismo orden que en el acta impresa). */
export const puntosRevision = [
  ["pintura", "Pintura y carrocería"],
  ["parabrisas", "Parabrisas"],
  ["lunas", "Lunas y ventanas"],
  ["espejos", "Espejos"],
  ["luces", "Faros y luces"],
  ["aros", "Aros"],
  ["tapas", "Tapas de aro"],
  ["llantas", "Llantas"],
  ["repuesto", "Llanta de repuesto"],
  ["herramientas", "Gata y llave de ruedas"],
  ["plumillas", "Plumillas"],
  ["radio", "Radio o pantalla"],
  ["tapiz", "Tapiz y asientos"],
] as const;
export type PuntoRevision = (typeof puntosRevision)[number][0];

/**
 * Punto agregado en Configuración → Catálogos (PT-11.4), además de los 13 base. El acta
 * guarda su nombre en `revision.adicionales` para imprimirlo aunque luego se renombre.
 */
export type PuntoAdicional = { clave: string; etiqueta: string };
const puntoAdicional = z.object({
  clave: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/),
  etiqueta: z.string().min(1).max(80),
});

/** Puntos de una revisión: los base y, si los tiene, los agregados. */
export function puntosDe(
  revision?: { adicionales?: PuntoAdicional[] } | null,
  adicionales: PuntoAdicional[] = revision?.adicionales ?? [],
): (readonly [string, string])[] {
  return [
    ...puntosRevision,
    ...adicionales.map((p) => [p.clave, p.etiqueta] as const),
  ];
}

export const estadosRevision = [
  ["bien", "Bien"],
  ["danado", "Con daño"],
  ["falta", "Falta"],
] as const;
export type EstadoRevision = (typeof estadosRevision)[number][0];

export const nivelesCombustible = [
  "vacío",
  "1/4",
  "1/2",
  "3/4",
  "lleno",
] as const;

/** Quién firma por el cliente. */
export const calidadesFirmante = [
  ["propietario", "Propietario"],
  ["encargado", "Encargado"],
  ["conductor", "Conductor"],
  ["representante", "Representante de la empresa"],
] as const;

export const etiquetaEstado = Object.fromEntries(estadosRevision) as Record<
  EstadoRevision,
  string
>;
export const etiquetaCalidad = Object.fromEntries(calidadesFirmante) as Record<
  string,
  string
>;

const texto = (max: number) => z.string().trim().max(max);
const estado = z.enum(["bien", "danado", "falta"]);

export const revisionGuardada = z.object({
  items: z.record(z.string(), estado),
  detalle: z.string(),
  objetos: z.string(),
  llaves: z.number().int().nullable(),
  adicionales: z.array(puntoAdicional).optional(),
  danos: z
    .custom<DanoVehiculo[]>((valor) => {
      try {
        validarDanos(valor);
        return true;
      } catch {
        return false;
      }
    })
    .optional(),
});
export type Revision = z.infer<typeof revisionGuardada>;

/** Datos del acta que llegan desde un formulario (campos planos de FormData). */
const formulario = z
  .object({
    combustible: z.enum(nivelesCombustible),
    detalle: texto(1000),
    objetos: texto(500),
    llaves: z
      .string()
      .trim()
      .regex(/^(\d{1,2})?$/),
    firmante_nombre: texto(120),
    firmante_documento: z
      .string()
      .trim()
      .transform((valor) => valor.replace(/\s/g, "").toUpperCase())
      .pipe(z.string().regex(/^([0-9A-Z-]{6,15})?$/)),
    firmante_calidad: z.enum([
      "",
      "propietario",
      "encargado",
      "conductor",
      "representante",
    ]),
    ...Object.fromEntries(
      puntosRevision.map(([clave]) => [`revision_${clave}`, estado]),
    ),
  })
  .passthrough();

export type ResultadoActa =
  { ok: true; datos: Record<string, unknown> } | { ok: false; error: string };

/**
 * Convierte los campos del formulario en el objeto que esperan las funciones de la base.
 * «exigirFirmante»: la salida exige quién recibe y si lo hace conforme.
 */
export function actaDesdeFormulario(
  campos: Record<string, FormDataEntryValue>,
  tipo: "ingreso" | "salida",
): ResultadoActa {
  const valores = Object.fromEntries(
    Object.entries(campos).map(([clave, valor]) => [
      clave,
      typeof valor === "string" ? valor : "",
    ]),
  );
  // Puntos agregados que mostró el formulario (la base vuelve a exigir los vigentes).
  let adicionales: PuntoAdicional[] = [];
  try {
    if (valores.revision_adicionales)
      adicionales = z
        .array(puntoAdicional)
        .max(40)
        .parse(JSON.parse(valores.revision_adicionales));
  } catch {
    return {
      ok: false,
      error: "Recarga la página: cambió la lista de puntos del acta.",
    };
  }
  const leido = formulario.safeParse({
    detalle: "",
    objetos: "",
    llaves: "",
    firmante_nombre: "",
    firmante_documento: "",
    firmante_calidad: "",
    ...valores,
  });
  if (!leido.success)
    return {
      ok: false,
      error:
        "Revisa el acta: marca cada punto del vehículo, el combustible y, si lo indicas, un documento válido.",
    };
  const d = leido.data as z.infer<typeof formulario> &
    Record<string, string | undefined>;
  const items = Object.fromEntries(
    puntosDe(null, adicionales).map(([clave]) => [
      clave,
      d[`revision_${clave}`],
    ]),
  );
  if (
    Object.values(items).some(
      (valor) => !estadosRevision.some(([e]) => e === valor),
    )
  )
    return {
      ok: false,
      error:
        "Revisa el acta: marca cada punto del vehículo, el combustible y, si lo indicas, un documento válido.",
    };
  if (Object.values(items).some((valor) => valor !== "bien") && !d.detalle)
    return { ok: false, error: "Describe los daños o faltantes marcados." };
  const nombre = d.firmante_nombre;
  if (nombre && nombre.length < 2)
    return { ok: false, error: "Escribe el nombre de quien firma." };
  if (
    Boolean(nombre) !== Boolean(d.firmante_calidad) ||
    (d.firmante_documento && !nombre)
  )
    return {
      ok: false,
      error: "Indica el nombre y la calidad de quien firma por el cliente.",
    };
  if (valores.dano_pendiente === "si")
    return { ok: false, error: "Añade o cancela el daño pendiente." };
  let danos: DanoVehiculo[] | undefined;
  try {
    if (valores.danos !== undefined)
      danos = validarDanos(JSON.parse(valores.danos));
  } catch {
    return {
      ok: false,
      error: "Revisa las zonas, tipos y observaciones de los daños.",
    };
  }
  const datos: Record<string, unknown> = {
    combustible: d.combustible,
    revision: {
      items,
      detalle: d.detalle,
      objetos: d.objetos,
      llaves: d.llaves,
      ...(danos === undefined ? {} : { danos }),
    },
    firmante_nombre: nombre,
    firmante_documento: d.firmante_documento,
    firmante_calidad: d.firmante_calidad,
  };
  if (tipo === "salida") {
    if (!nombre)
      return {
        ok: false,
        error: "Indica quién recibe el vehículo y en qué calidad.",
      };
    const conforme = valores.conforme;
    const observacion = (valores.observacion_cliente ?? "").trim();
    if (conforme !== "si" && conforme !== "no")
      return { ok: false, error: "Indica si el cliente recibe conforme." };
    if (conforme === "no" && !observacion)
      return { ok: false, error: "Escribe la observación del cliente." };
    if (observacion.length > 500)
      return {
        ok: false,
        error: "La observación del cliente admite hasta 500 caracteres.",
      };
    datos.conforme = conforme === "si";
    datos.observacion_cliente = observacion;
  }
  return { ok: true, datos };
}

const n = z.coerce.number();
const acta = z.object({
  tipo: z.enum(["ingreso", "salida"]),
  registrada: z.string(),
  kilometraje: n,
  combustible: z.string().nullable(),
  observaciones: z.string(),
  revision: z.union([revisionGuardada, z.object({}).strict()]),
  firmante_nombre: z.string().nullable(),
  firmante_documento: z.string().nullable(),
  firmante_calidad: z.string().nullable(),
  conforme: z.boolean().nullable(),
  observacion_cliente: z.string().nullable(),
  registrada_por: z.string().nullable(),
});
export type ActaGuardada = z.infer<typeof acta>;

/** Respuesta de acta_visita_erp. */
export const datosActaVisita = z.object({
  visita: z.object({
    id: z.string(),
    ingreso: z.string(),
    salida: z.string().nullable(),
    estado: z.string(),
  }),
  empresa: z
    .object({
      nombre: z.string(),
      nombre_comercial: z.string(),
      ruc: z.string(),
      direccion: z.string(),
      telefono: z.string(),
    })
    .nullable(),
  cliente: z.object({
    nombre: z.string(),
    documento: z.string().nullable(),
    telefono: z.string().nullable(),
  }),
  vehiculo: z.object({
    placa: z.string(),
    marca: z.string(),
    modelo: z.string(),
    anio: n.nullable(),
    color: z.string().nullable(),
    vin: z.string().nullable(),
  }),
  actas: z.array(acta),
  cotizacion: z
    .object({
      descripcion: z.string(),
      rechazada: z.boolean(),
      motivo_rechazo: z.string().nullable(),
    })
    .nullable(),
  orden: z
    .object({
      descripcion: z.string(),
      garantia_dias: n,
      garantia_hasta: z.string().nullable(),
      mecanico: z.string().nullable(),
      // Los agrega la ruta del PDF desde ordenes_trabajo (PT-21.1).
      codigo: z.string().optional(),
      motivo_ingreso: z.string().nullable().optional(),
      problemas_reportados: z.string().nullable().optional(),
    })
    .nullable(),
  trabajos: z.array(
    z.object({
      tipo: z.string(),
      descripcion: z.string(),
      cantidad: n,
    }),
  ),
  aviso_trabajos: z.string().optional(),
  // Los agrega la ruta del PDF desde ot_piezas_retiradas (PT-23.2).
  piezas_retiradas: z
    .array(
      z.object({
        descripcion: z.string(),
        cantidad: n,
        unidad: z.string(),
        cliente_se_lleva: z.boolean(),
      }),
    )
    .optional(),
});

/** Texto de una pieza retirada para el acta de salida. */
export function textoPiezaRetirada(p: {
  descripcion: string;
  cantidad: number;
  unidad: string;
  cliente_se_lleva: boolean;
}) {
  return `${p.cantidad} ${p.unidad} · ${p.descripcion} · ${p.cliente_se_lleva ? "el cliente se la lleva" : "queda en el taller"}`;
}
export type DatosActaVisita = z.infer<typeof datosActaVisita>;

/** La revisión guardada, o null si el acta se registró sin ella. */
/** Puntos de la lista de control que no quedaron «bien», con su estado (orden del acta). */
export function puntosConObservacion(revision: Revision): string[] {
  return puntosDe(revision)
    .filter(
      ([clave]) => revision.items[clave] && revision.items[clave] !== "bien",
    )
    .map(
      ([clave, etiqueta]) =>
        `${etiqueta}: ${etiquetaEstado[revision.items[clave]]}`,
    );
}

export function revisionDe(valor: ActaGuardada["revision"]): Revision | null {
  return "items" in valor ? (valor as Revision) : null;
}

/** Estado de los formularios de acta: el error y lo escrito, para no perder lo marcado. */
export type EstadoActa = {
  error: string;
  valores: Record<string, string> | null;
  intento: number;
};
export const estadoActaInicial: EstadoActa = {
  error: "",
  valores: null,
  intento: 0,
};

/** Campos de texto de un FormData (los archivos se ignoran). */
export function valoresFormulario(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter(
      (par): par is [string, string] => typeof par[1] === "string",
    ),
  );
}

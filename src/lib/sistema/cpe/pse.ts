/**
 * Adaptador para proveedores PSE/OSE con API JSON estilo Nubefact
 * (operaciones «generar_comprobante» y «consultar_comprobante»).
 * Homologa los campos con la documentación de tu proveedor antes de pasar a producción.
 */
import type { Venta } from "../documentos-venta/modelo.ts";
import type { ConfigCpe } from "./config.ts";

type Json = Record<string, unknown>;

export type Comprobante = {
  id: string;
  tipo: "boleta" | "factura" | "nota_credito";
  serie: string;
  numero: number;
  fecha_emision: string; // AAAA-MM-DD
};

export type Respuesta = {
  estado: "aceptado" | "rechazado" | "pendiente" | "incierto";
  codigo: string | null;
  mensaje: string;
  hash: string | null;
  pdf: string | null;
  xml: string | null;
  cdr: string | null;
};

/** Código del tipo de comprobante en la API del proveedor (1 factura, 2 boleta, 3 nota de crédito). */
const codigoTipo = { factura: 1, boleta: 2, nota_credito: 3 } as const;
const nombreTipo = {
  factura: "La Factura",
  boleta: "La Boleta",
  nota_credito: "La Nota de crédito",
} as const;

const dos = (c: number) => (c / 100).toFixed(2);
const unitario = (c: number, cantidad: number) =>
  Number((c / 100 / cantidad).toFixed(10));

/** AAAA-MM-DD → DD-MM-AAAA, el formato de fechas de la API. */
const fechaApi = (fecha: string) => fecha.split("-").reverse().join("-");

/**
 * Forma de pago de la factura (obligatoria en SUNAT desde 2021): sin datos es contado; al
 * crédito se envían las cuotas con su fecha de pago y el vencimiento de la última.
 */
function formaPago(cpe: Comprobante, venta: Venta): Json {
  if (cpe.tipo !== "factura" || venta.pago.forma !== "credito") return {};
  const cuotas = venta.pago.cuotas;
  return {
    condiciones_de_pago: "CRÉDITO",
    fecha_de_vencimiento: fechaApi(cuotas[cuotas.length - 1]?.fecha ?? ""),
    venta_al_credito: cuotas.map((q, i) => ({
      cuota: i + 1,
      fecha_de_pago: fechaApi(q.fecha),
      importe: dos(q.importe),
    })),
  };
}

export function payloadEmision(cpe: Comprobante, venta: Venta): Json {
  const [anio, mes, dia] = cpe.fecha_emision.split("-");
  const documento = venta.cliente.documento ?? "";
  return {
    ...formaPago(cpe, venta),
    operacion: "generar_comprobante",
    tipo_de_comprobante: codigoTipo[cpe.tipo],
    serie: cpe.serie,
    numero: cpe.numero,
    sunat_transaction: 1,
    cliente_tipo_de_documento: venta.cliente.tipo ?? "-",
    cliente_numero_de_documento: documento || "-",
    cliente_denominacion: venta.cliente.nombre,
    cliente_direccion: venta.cliente.direccion ?? "",
    fecha_de_emision: `${dia}-${mes}-${anio}`,
    moneda: 1,
    porcentaje_de_igv: 18,
    total_gravada: dos(venta.totales.subtotal),
    total_igv: dos(venta.totales.igv),
    total: dos(venta.totales.total),
    enviar_automaticamente_a_la_sunat: true,
    enviar_automaticamente_al_cliente: false,
    codigo_unico: cpe.id,
    formato_de_pdf: "A4",
    observaciones: venta.cliente.placa ? `Placa ${venta.cliente.placa}` : "",
    items: venta.lineas.map((linea, i) => ({
      unidad_de_medida: linea.unidad ?? "NIU",
      codigo: String(i + 1),
      descripcion: linea.descripcion,
      cantidad: linea.cantidad,
      valor_unitario: unitario(linea.subtotal, linea.cantidad),
      precio_unitario: unitario(linea.subtotal + linea.igv, linea.cantidad),
      descuento: "",
      subtotal: dos(linea.subtotal),
      tipo_de_igv: 1,
      igv: dos(linea.igv),
      total: dos(linea.subtotal + linea.igv),
      anticipo_regularizacion: false,
    })),
  };
}

/** Tipos de nota de crédito admitidos (catálogo 09 de SUNAT): todos anulan el total del comprobante. */
export const tiposNotaCredito = {
  "01": "Anulación de la operación",
  "02": "Anulación por error en el RUC",
  "06": "Devolución total",
} as const;
export type TipoNotaCredito = keyof typeof tiposNotaCredito;

/** Nota de crédito total sobre una boleta o factura ya aceptada: repite sus líneas e importes. */
export function payloadNotaCredito(
  nota: Comprobante,
  afectado: Comprobante,
  tipoNota: TipoNotaCredito,
  motivo: string,
  venta: Venta,
): Json {
  if (afectado.tipo === "nota_credito" || nota.tipo !== "nota_credito")
    throw new Error("La nota de crédito debe afectar a una boleta o factura.");
  return {
    ...payloadEmision(nota, venta),
    documento_que_se_modifica_tipo: codigoTipo[afectado.tipo],
    documento_que_se_modifica_serie: afectado.serie,
    documento_que_se_modifica_numero: afectado.numero,
    tipo_de_nota_de_credito: Number(tipoNota),
    observaciones: motivo.slice(0, 250),
  };
}

export function payloadConsulta(cpe: Comprobante): Json {
  return {
    operacion: "consultar_comprobante",
    tipo_de_comprobante: codigoTipo[cpe.tipo],
    serie: cpe.serie,
    numero: cpe.numero,
  };
}

const texto = (valor: unknown, max: number) =>
  typeof valor === "string" && valor.trim() ? valor.trim().slice(0, max) : null;
const enlace = (valor: unknown) => {
  const v = texto(valor, 2048);
  try {
    return v && new URL(v).protocol === "https:" ? v : null;
  } catch {
    return null;
  }
};

/** Interpreta la respuesta HTTP del proveedor. Ante cualquier duda devuelve «incierto»: consultar, no reenviar. */
export function interpretarRespuesta(
  cpe: Comprobante,
  status: number,
  body: Json,
): Respuesta {
  const base = { hash: null, pdf: null, xml: null, cdr: null };
  if (status === 0 || status >= 500)
    return {
      ...base,
      estado: "incierto",
      codigo: null,
      mensaje:
        texto(body.error, 300) ??
        "Sin respuesta confirmada del proveedor. Consulta el estado antes de reintentar.",
    };
  const errores = texto(body.errors, 500) ?? texto(body.error, 500);
  if (status >= 400 && errores && /exist|duplic|registrad/i.test(errores))
    return {
      ...base,
      estado: "incierto",
      codigo: null,
      mensaje: `${errores} Consulta el estado en lugar de reenviar.`,
    };
  if (status >= 400)
    return {
      ...base,
      estado: "rechazado",
      codigo: texto(String(body.codigo ?? status), 24),
      mensaje: errores ?? `El proveedor rechazó la solicitud (HTTP ${status}).`,
    };
  const coincide =
    String(body.tipo_de_comprobante ?? "") === String(codigoTipo[cpe.tipo]) &&
    String(body.serie ?? "") === cpe.serie &&
    String(body.numero ?? "") === String(cpe.numero);
  if (!coincide)
    return {
      ...base,
      estado: "incierto",
      codigo: null,
      mensaje:
        errores ??
        "La respuesta no corresponde a este comprobante. Consulta el estado en el proveedor.",
    };
  const codigo =
    body.sunat_responsecode === undefined || body.sunat_responsecode === null
      ? null
      : String(body.sunat_responsecode).trim();
  const mensaje =
    texto(body.sunat_description, 500) ?? errores ?? "Respuesta del proveedor.";
  if (body.aceptada_por_sunat === true && codigo === "0")
    return {
      estado: "aceptado",
      codigo: "0",
      mensaje,
      hash: texto(body.codigo_hash, 200),
      pdf: enlace(body.enlace_del_pdf),
      xml: enlace(body.enlace_del_xml),
      cdr: enlace(body.enlace_del_cdr),
    };
  if (
    codigo &&
    codigo !== "0" &&
    /^\d+$/.test(codigo) &&
    Number(codigo) >= 2000
  )
    return { ...base, estado: "rechazado", codigo, mensaje };
  return {
    ...base,
    estado: "pendiente",
    codigo,
    mensaje:
      texto(body.sunat_description, 500) ??
      "El proveedor recibió el comprobante; SUNAT aún no confirma. Consulta más tarde.",
  };
}

export async function llamarProveedor(
  config: ConfigCpe,
  payload: Json,
  transporte: typeof fetch = fetch,
): Promise<{ status: number; body: Json }> {
  if (!config.url || !config.token)
    return {
      status: 0,
      body: { error: "Proveedor sin URL o token configurados." },
    };
  try {
    const respuesta = await transporte(config.url, {
      method: "POST",
      headers: {
        Authorization: `Token token="${config.token}"`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(25_000),
    });
    const bruto = await respuesta.text();
    if (bruto.length > 100_000)
      return {
        status: respuesta.status,
        body: { error: "Respuesta demasiado extensa." },
      };
    try {
      const body: unknown = JSON.parse(bruto);
      if (body && typeof body === "object" && !Array.isArray(body))
        return { status: respuesta.status, body: body as Json };
    } catch {
      /* Respuesta no JSON: no se guarda. */
    }
    return {
      status: respuesta.status >= 400 ? respuesta.status : 502,
      body: { error: "El proveedor no devolvió JSON." },
    };
  } catch {
    return {
      status: 0,
      body: {
        error:
          "Corte de red o tiempo agotado. Consulta el estado, no reenvíes.",
      },
    };
  }
}

/** Respuesta del modo simulado: acepta en pruebas sin llamar a ningún servicio externo. */
export function respuestaSimulada(cpe: Comprobante): {
  status: number;
  body: Json;
} {
  return {
    status: 200,
    body: {
      tipo_de_comprobante: codigoTipo[cpe.tipo],
      serie: cpe.serie,
      numero: cpe.numero,
      aceptada_por_sunat: true,
      sunat_responsecode: "0",
      sunat_description: `SIMULADO · ${nombreTipo[cpe.tipo]} ${cpe.serie}-${cpe.numero} fue aceptada en el modo de prueba. No tiene validez tributaria.`,
      codigo_hash: "SIMULADO",
    },
  };
}

// ---------------------------------------------------------------- Comunicación de baja (PT-14.2)
// Operaciones «generar_anulacion» y «consultar_anulacion» del mismo estilo de API. El proveedor
// devuelve un ticket; SUNAT confirma después. Homologar los campos con el proveedor elegido.

export type RespuestaBaja = {
  estado: Respuesta["estado"];
  codigo: string | null;
  mensaje: string;
  ticket: string | null;
  xml: string | null;
  cdr: string | null;
};

export function payloadBaja(cpe: Comprobante, motivo: string): Json {
  if (cpe.tipo === "nota_credito")
    throw new Error("La baja se comunica sobre una boleta o factura.");
  return {
    operacion: "generar_anulacion",
    tipo_de_comprobante: codigoTipo[cpe.tipo],
    serie: cpe.serie,
    numero: cpe.numero,
    motivo: motivo.trim().slice(0, 100),
    codigo_unico: cpe.id,
  };
}

export function payloadConsultaBaja(cpe: Comprobante): Json {
  return { ...payloadConsulta(cpe), operacion: "consultar_anulacion" };
}

/** Interpreta la respuesta de una baja. Ante cualquier duda, «incierto»: consultar, no reenviar. */
export function interpretarRespuestaBaja(
  cpe: Comprobante,
  status: number,
  body: Json,
): RespuestaBaja {
  const r = interpretarRespuesta(cpe, status, body);
  const ticket = texto(body.sunat_ticket_numero, 60);
  return {
    estado: r.estado,
    codigo: r.codigo,
    mensaje:
      r.estado === "pendiente"
        ? `El proveedor recibió la baja${ticket ? " (ticket " + ticket + ")" : ""}; SUNAT aún no confirma. Consulta más tarde.`
        : r.mensaje,
    ticket,
    xml: r.xml,
    cdr: r.cdr,
  };
}

/** Respuesta del modo simulado: acepta la baja en pruebas sin llamar a ningún servicio externo. */
export function respuestaSimuladaBaja(cpe: Comprobante): {
  status: number;
  body: Json;
} {
  const simulada = respuestaSimulada(cpe);
  return {
    status: simulada.status,
    body: {
      ...simulada.body,
      sunat_ticket_numero: "SIMULADO-" + cpe.serie + "-" + cpe.numero,
      sunat_description: `SIMULADO · La baja de ${cpe.serie}-${cpe.numero} fue aceptada en el modo de prueba. No tiene validez tributaria.`,
    },
  };
}

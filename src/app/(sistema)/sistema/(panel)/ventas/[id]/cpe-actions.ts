"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import {
  conSeriesConfiguradas,
  leerParametros,
} from "@/lib/sistema/parametros";
import {
  type Comprobante,
  interpretarRespuesta,
  llamarProveedor,
  payloadConsulta,
  payloadEmision,
  payloadNotaCredito,
  respuestaSimulada,
  type TipoNotaCredito,
} from "@/lib/sistema/cpe/pse";
import {
  datosDocumentoVenta,
  ventaParaDocumento,
} from "@/lib/sistema/documentos-venta/desde-venta";
import { esRuc, revisarVenta } from "@/lib/sistema/documentos-venta/modelo";
import { posibleDetraccion } from "@/lib/sistema/cpe/reglas";

export type EstadoCpe = { error: string; ok: string };
const ruta = (venta: string) => `/sistema/ventas/${venta}`;
const texto = z.string().trim();

const preparacion = z.discriminatedUnion("tipo", [
  z.object({
    venta: z.uuid(),
    tipo: z.literal("factura"),
    receptor: texto.min(2).max(120),
    documento: texto.regex(/^\d{11}$/),
    direccion: texto.min(3).max(200),
  }),
  z.object({
    venta: z.uuid(),
    tipo: z.literal("boleta"),
    receptor: texto.min(2).max(120),
    documento: texto.regex(/^\d{8}$/),
    direccion: texto.max(200),
  }),
]);

export async function prepararComprobante(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  // Series de Configuración → Parámetros sobre las variables CPE_SERIE_* (PT-11.3).
  const estado = conSeriesConfiguradas(
    leerConfigCpe(),
    await leerParametros(client),
  );
  if (!estado.listo)
    return {
      error:
        "La emisión electrónica no está configurada. Revisa Configuración → Facturación electrónica (SUNAT).",
      ok: "",
    };
  const datos = preparacion.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error:
        "Revisa los datos del receptor: la factura necesita RUC de 11 dígitos y dirección; la boleta, DNI de 8 dígitos.",
      ok: "",
    };
  const d = datos.data;
  if (d.tipo === "factura") {
    if (!esRuc(d.documento))
      return {
        error:
          "Ese RUC no existe: revisa los dígitos, el último no corresponde.",
        ok: "",
      };
    // El envío automático aún no informa la detracción: mejor no emitir una factura incompleta.
    const [venta, lineas] = await Promise.all([
      client
        .from("ventas_taller")
        .select("total")
        .eq("id", d.venta)
        .maybeSingle(),
      client.from("ventas_taller_items").select("tipo").eq("venta_id", d.venta),
    ]);
    if (venta.error || !venta.data || lineas.error)
      return { error: "No se pudo leer la venta. Inténtalo de nuevo.", ok: "" };
    if (posibleDetraccion("factura", Number(venta.data.total), lineas.data))
      return {
        error:
          "Esta factura incluye servicio y pasa de S/ 700: puede llevar detracción del 12 % y el envío automático todavía no la informa. Emítela en el portal de SUNAT con el modo manual (Configuración → Facturación electrónica).",
        ok: "",
      };
  }
  const { error } = await client.rpc("preparar_cpe_venta", {
    p_venta: d.venta,
    p_ambiente: estado.config.ambiente,
    p_tipo: d.tipo,
    p_serie: estado.config.series[d.tipo],
    p_primer_numero: estado.config.primerNumero,
    p_receptor: d.receptor,
    p_documento: d.documento,
    p_direccion: d.direccion,
  });
  if (error)
    return {
      error:
        error.code === "22023"
          ? error.message
          : "No se pudo reservar el comprobante.",
      ok: "",
    };
  revalidatePath(ruta(d.venta));
  return {
    error: "",
    ok: "Comprobante reservado. Revísalo y envíalo a SUNAT.",
  };
}

type Contexto = {
  venta: string;
  cpe: Comprobante & {
    tipo: "boleta" | "factura";
    estado: string;
    ambiente: string;
  };
};

async function contexto(
  client: Awaited<ReturnType<typeof requireAccess>>["client"],
  form: FormData,
): Promise<Contexto | string> {
  const venta = z.uuid().safeParse(form.get("venta"));
  if (!venta.success) return "Venta inválida.";
  const { data, error } = await client
    .from("cpe_ventas_erp")
    .select("id,tipo,serie,numero,fecha_emision,estado,ambiente")
    .eq("venta_id", venta.data)
    .maybeSingle();
  if (error || !data) return "La venta no tiene un comprobante reservado.";
  return { venta: venta.data, cpe: data as Contexto["cpe"] };
}

async function registrar(
  ctx: { venta: string; cpe: { id: string } },
  respuesta: ReturnType<typeof interpretarRespuesta>,
  proveedor: "simulado" | "pse",
  funcion:
    | "registrar_respuesta_cpe"
    | "registrar_respuesta_nota_credito" = "registrar_respuesta_cpe",
): Promise<EstadoCpe> {
  const servicio = adminClient();
  if (!servicio)
    return {
      error:
        "Falta la clave de servicio para guardar la respuesta. Consulta el estado cuando esté configurada.",
      ok: "",
    };
  const { data: guardada, error } = await servicio.rpc(funcion, {
    p_id: ctx.cpe.id,
    p_estado: respuesta.estado,
    p_codigo: respuesta.codigo,
    p_mensaje: respuesta.mensaje,
    p_hash: respuesta.hash,
    p_pdf: respuesta.pdf,
    p_xml: respuesta.xml,
    p_cdr: respuesta.cdr,
    p_proveedor: proveedor,
  });
  revalidatePath(ruta(ctx.venta));
  if (error || guardada !== true)
    return {
      error:
        "El proveedor respondió, pero no se pudo guardar. Usa «Consultar estado» para sincronizar.",
      ok: "",
    };
  const titulo = {
    aceptado:
      proveedor === "simulado"
        ? "Aceptado en simulación; sin validez fiscal."
        : "Aceptado por SUNAT.",
    rechazado: "Rechazado.",
    pendiente: "Pendiente de SUNAT.",
    incierto: "Resultado por confirmar.",
  }[respuesta.estado];
  return respuesta.estado === "rechazado" || respuesta.estado === "incierto"
    ? { error: `${titulo} ${respuesta.mensaje}`, ok: "" }
    : { error: "", ok: `${titulo} ${respuesta.mensaje}` };
}

export async function emitirComprobante(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  const estado = leerConfigCpe();
  if (!estado.listo)
    return { error: "La emisión electrónica no está configurada.", ok: "" };
  const ctx = await contexto(client, form);
  if (typeof ctx === "string") return { error: ctx, ok: "" };
  if (ctx.cpe.ambiente !== estado.config.ambiente)
    return {
      error: `Este comprobante se reservó en el ambiente de ${ctx.cpe.ambiente} y la conexión actual es de ${estado.config.ambiente}.`,
      ok: "",
    };
  if (ctx.cpe.estado !== "preparado")
    return {
      error: "Este comprobante ya fue enviado. Consulta su estado.",
      ok: "",
    };

  const { data } = await client.rpc("documento_venta_erp", {
    p_venta: ctx.venta,
  });
  const datos = datosDocumentoVenta.safeParse(data);
  if (!datos.success) return { error: "No se pudo leer la venta.", ok: "" };
  const venta = ventaParaDocumento(datos.data, ctx.cpe.tipo, {
    establecimiento: process.env.CPE_ESTABLECIMIENTO,
  });
  const pendientes = revisarVenta(ctx.cpe.tipo, venta);
  if (pendientes.length)
    return {
      error: `Completa antes de enviar: ${pendientes.join("; ")}.`,
      ok: "",
    };

  const { data: iniciado, error } = await client.rpc("iniciar_envio_cpe", {
    p_id: ctx.cpe.id,
  });
  if (error || !iniciado)
    return {
      error:
        "No se pudo iniciar el envío. El comprobante debe emitirse el mismo día en que se reservó.",
      ok: "",
    };
  const { proveedor } = estado.config;
  const http =
    proveedor === "simulado"
      ? respuestaSimulada(ctx.cpe)
      : await llamarProveedor(estado.config, payloadEmision(ctx.cpe, venta));
  return registrar(
    ctx,
    interpretarRespuesta(ctx.cpe, http.status, http.body),
    proveedor,
  );
}

export async function consultarComprobante(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  const estado = leerConfigCpe();
  if (!estado.listo)
    return { error: "La emisión electrónica no está configurada.", ok: "" };
  const ctx = await contexto(client, form);
  if (typeof ctx === "string") return { error: ctx, ok: "" };
  if (ctx.cpe.ambiente !== estado.config.ambiente)
    return {
      error: `Este comprobante se reservó en el ambiente de ${ctx.cpe.ambiente} y la conexión actual es de ${estado.config.ambiente}.`,
      ok: "",
    };
  if (!["enviando", "pendiente", "incierto"].includes(ctx.cpe.estado))
    return {
      error: "Este comprobante no tiene una consulta pendiente.",
      ok: "",
    };
  const { proveedor } = estado.config;
  const http =
    proveedor === "simulado"
      ? respuestaSimulada(ctx.cpe)
      : await llamarProveedor(estado.config, payloadConsulta(ctx.cpe));
  return registrar(
    ctx,
    interpretarRespuesta(ctx.cpe, http.status, http.body),
    proveedor,
  );
}

// ---------------------------------------------------------------- Notas de crédito

const nota = z.object({
  venta: z.uuid(),
  tipo_nota: z.enum(["01", "02", "06"]),
  motivo: texto.min(3).max(240),
});

export async function prepararNotaCredito(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  // Series de Configuración → Parámetros sobre las variables CPE_SERIE_* (PT-11.3).
  const estado = conSeriesConfiguradas(
    leerConfigCpe(),
    await leerParametros(client),
  );
  if (!estado.listo)
    return { error: "La emisión electrónica no está configurada.", ok: "" };
  const datos = nota.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return { error: "Elige el tipo de nota y escribe el motivo.", ok: "" };
  const { data: cpe } = await client
    .from("cpe_ventas_erp")
    .select("tipo")
    .eq("venta_id", datos.data.venta)
    .maybeSingle();
  if (!cpe) return { error: "La venta no tiene comprobante.", ok: "" };
  const { error } = await client.rpc("preparar_nota_credito", {
    p_venta: datos.data.venta,
    p_ambiente: estado.config.ambiente,
    p_serie: estado.config.seriesNota[cpe.tipo as "boleta" | "factura"],
    p_primer_numero: estado.config.primerNumero,
    p_tipo_nota: datos.data.tipo_nota,
    p_motivo: datos.data.motivo,
  });
  if (error)
    return {
      error:
        error.code === "22023"
          ? `${error.message}.`
          : "No se pudo reservar la nota de crédito.",
      ok: "",
    };
  revalidatePath(ruta(datos.data.venta));
  return { error: "", ok: "Nota de crédito reservada. Envíala a SUNAT." };
}

type ContextoNota = {
  venta: string;
  cpe: Comprobante & { id: string; estado: string; ambiente: string };
  afectado: Comprobante;
  tipoNota: TipoNotaCredito;
  motivo: string;
};

async function contextoNota(
  client: Awaited<ReturnType<typeof requireAccess>>["client"],
  form: FormData,
): Promise<ContextoNota | string> {
  const venta = z.uuid().safeParse(form.get("venta"));
  if (!venta.success) return "Venta inválida.";
  const [n, c] = await Promise.all([
    client
      .from("notas_credito_erp")
      .select("id,serie,numero,fecha_emision,estado,ambiente,tipo_nota,motivo")
      .eq("venta_id", venta.data)
      .maybeSingle(),
    client
      .from("cpe_ventas_erp")
      .select("id,tipo,serie,numero,fecha_emision")
      .eq("venta_id", venta.data)
      .maybeSingle(),
  ]);
  if (n.error || !n.data || c.error || !c.data)
    return "La venta no tiene una nota de crédito reservada.";
  return {
    venta: venta.data,
    cpe: { ...n.data, tipo: "nota_credito" },
    afectado: c.data as Comprobante,
    tipoNota: n.data.tipo_nota as TipoNotaCredito,
    motivo: n.data.motivo,
  };
}

export async function emitirNotaCredito(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  const estado = leerConfigCpe();
  if (!estado.listo)
    return { error: "La emisión electrónica no está configurada.", ok: "" };
  const ctx = await contextoNota(client, form);
  if (typeof ctx === "string") return { error: ctx, ok: "" };
  if (ctx.cpe.ambiente !== estado.config.ambiente)
    return {
      error: `La nota se reservó en el ambiente de ${ctx.cpe.ambiente} y la conexión actual es de ${estado.config.ambiente}.`,
      ok: "",
    };
  if (ctx.cpe.estado !== "preparado")
    return { error: "La nota ya fue enviada. Consulta su estado.", ok: "" };
  const { data } = await client.rpc("documento_venta_erp", {
    p_venta: ctx.venta,
  });
  const datos = datosDocumentoVenta.safeParse(data);
  if (!datos.success) return { error: "No se pudo leer la venta.", ok: "" };
  const venta = ventaParaDocumento(
    datos.data,
    ctx.afectado.tipo as "boleta" | "factura",
    { establecimiento: process.env.CPE_ESTABLECIMIENTO },
  );
  const { data: iniciado, error } = await client.rpc(
    "iniciar_envio_nota_credito",
    { p_id: ctx.cpe.id },
  );
  if (error || !iniciado)
    return {
      error:
        "No se pudo iniciar el envío. La nota debe emitirse el mismo día en que se reservó.",
      ok: "",
    };
  const { proveedor } = estado.config;
  const http =
    proveedor === "simulado"
      ? respuestaSimulada(ctx.cpe)
      : await llamarProveedor(
          estado.config,
          payloadNotaCredito(
            ctx.cpe,
            ctx.afectado,
            ctx.tipoNota,
            ctx.motivo,
            venta,
          ),
        );
  return registrar(
    ctx,
    interpretarRespuesta(ctx.cpe, http.status, http.body),
    proveedor,
    "registrar_respuesta_nota_credito",
  );
}

export async function consultarNotaCredito(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  const estado = leerConfigCpe();
  if (!estado.listo)
    return { error: "La emisión electrónica no está configurada.", ok: "" };
  const ctx = await contextoNota(client, form);
  if (typeof ctx === "string") return { error: ctx, ok: "" };
  if (ctx.cpe.ambiente !== estado.config.ambiente)
    return {
      error: `La nota se reservó en el ambiente de ${ctx.cpe.ambiente} y la conexión actual es de ${estado.config.ambiente}.`,
      ok: "",
    };
  if (!["enviando", "pendiente", "incierto"].includes(ctx.cpe.estado))
    return { error: "Esta nota no tiene una consulta pendiente.", ok: "" };
  const { proveedor } = estado.config;
  const http =
    proveedor === "simulado"
      ? respuestaSimulada(ctx.cpe)
      : await llamarProveedor(estado.config, payloadConsulta(ctx.cpe));
  return registrar(
    ctx,
    interpretarRespuesta(ctx.cpe, http.status, http.body),
    proveedor,
    "registrar_respuesta_nota_credito",
  );
}

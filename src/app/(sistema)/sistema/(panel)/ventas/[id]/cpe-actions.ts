"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import {
  type Comprobante,
  interpretarRespuesta,
  llamarProveedor,
  payloadConsulta,
  payloadEmision,
  respuestaSimulada,
} from "@/lib/sistema/cpe/pse";
import {
  datosDocumentoVenta,
  ventaParaDocumento,
} from "@/lib/sistema/documentos-venta/desde-venta";
import { revisarVenta } from "@/lib/sistema/documentos-venta/modelo";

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
  const estado = leerConfigCpe();
  if (!estado.listo)
    return {
      error:
        "La emisión electrónica no está configurada. Revisa Facturación → Conexión SUNAT.",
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
  cpe: Comprobante & { estado: string; ambiente: string };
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
  ctx: Contexto,
  respuesta: ReturnType<typeof interpretarRespuesta>,
  proveedor: "simulado" | "pse",
): Promise<EstadoCpe> {
  const servicio = adminClient();
  if (!servicio)
    return {
      error:
        "Falta la clave de servicio para guardar la respuesta. Consulta el estado cuando esté configurada.",
      ok: "",
    };
  const { error } = await servicio.rpc("registrar_respuesta_cpe", {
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
  if (error)
    return {
      error:
        "El proveedor respondió, pero no se pudo guardar. Usa «Consultar estado» para sincronizar.",
      ok: "",
    };
  const titulo = {
    aceptado: "Aceptado por SUNAT.",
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

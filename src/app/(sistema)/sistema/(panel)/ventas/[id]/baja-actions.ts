"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import {
  type Comprobante,
  interpretarRespuestaBaja,
  llamarProveedor,
  payloadBaja,
  payloadConsultaBaja,
  type RespuestaBaja,
  respuestaSimuladaBaja,
} from "@/lib/sistema/cpe/pse";
import type { EstadoCpe } from "./cpe-actions";

const ruta = (venta: string) => `/sistema/ventas/${venta}`;
const preparacion = z.object({
  venta: z.uuid(),
  motivo: z.string().trim().min(3).max(100),
});

/** PT-14.2: reserva la comunicación de baja de un comprobante aceptado (solo admin). */
export async function prepararBaja(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  const estado = leerConfigCpe();
  if (!estado.listo)
    return { error: "La emisión electrónica no está configurada.", ok: "" };
  const datos = preparacion.safeParse(Object.fromEntries(form));
  if (!datos.success)
    return {
      error: "Escribe el motivo de la baja (3 a 100 caracteres).",
      ok: "",
    };
  const { error } = await client.rpc("preparar_baja_cpe", {
    p_venta: datos.data.venta,
    p_ambiente: estado.config.ambiente,
    p_motivo: datos.data.motivo,
  });
  if (error)
    return {
      error:
        error.code === "22023" || error.code === "42501"
          ? `${error.message}.`
          : "No se pudo reservar la baja.",
      ok: "",
    };
  revalidatePath(ruta(datos.data.venta));
  return { error: "", ok: "Baja reservada. Envíala a SUNAT." };
}

type ContextoBaja = {
  venta: string;
  baja: { id: string; estado: string; ambiente: string; motivo: string };
  cpe: Comprobante;
};

async function contextoBaja(
  client: Awaited<ReturnType<typeof requireAccess>>["client"],
  form: FormData,
): Promise<ContextoBaja | string> {
  const venta = z.uuid().safeParse(form.get("venta"));
  if (!venta.success) return "Venta inválida.";
  const [b, c] = await Promise.all([
    client
      .from("bajas_cpe_erp")
      .select("id,estado,ambiente,motivo")
      .eq("venta_id", venta.data)
      .neq("estado", "rechazado")
      .maybeSingle(),
    client
      .from("cpe_ventas_erp")
      .select("id,tipo,serie,numero,fecha_emision")
      .eq("venta_id", venta.data)
      .maybeSingle(),
  ]);
  if (b.error || !b.data || c.error || !c.data)
    return "La venta no tiene una baja en curso.";
  return { venta: venta.data, baja: b.data, cpe: c.data as Comprobante };
}

async function registrarBaja(
  ctx: ContextoBaja,
  r: RespuestaBaja,
  proveedor: "simulado" | "pse",
): Promise<EstadoCpe> {
  const servicio = adminClient();
  if (!servicio)
    return {
      error:
        "Falta la clave de servicio para guardar la respuesta. Consulta el estado cuando esté configurada.",
      ok: "",
    };
  const { data: guardada, error } = await servicio.rpc(
    "registrar_respuesta_baja_cpe",
    {
      p_id: ctx.baja.id,
      p_estado: r.estado,
      p_codigo: r.codigo,
      p_mensaje: r.mensaje,
      p_ticket: r.ticket,
      p_xml: r.xml,
      p_cdr: r.cdr,
      p_proveedor: proveedor,
    },
  );
  revalidatePath(ruta(ctx.venta));
  if (error || guardada !== true)
    return {
      error:
        "El proveedor respondió, pero no se pudo guardar. Usa «Consultar estado de la baja» para sincronizar.",
      ok: "",
    };
  const titulo = {
    aceptado:
      proveedor === "simulado"
        ? "Baja aceptada en simulación; sin validez fiscal."
        : "Baja aceptada por SUNAT. Ya puedes anular la venta.",
    rechazado: "Baja rechazada.",
    pendiente: "Baja pendiente de SUNAT.",
    incierto: "Resultado de la baja por confirmar.",
  }[r.estado];
  return r.estado === "rechazado" || r.estado === "incierto"
    ? { error: `${titulo} ${r.mensaje}`, ok: "" }
    : { error: "", ok: `${titulo} ${r.mensaje}` };
}

export async function emitirBaja(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  const estado = leerConfigCpe();
  if (!estado.listo)
    return { error: "La emisión electrónica no está configurada.", ok: "" };
  const ctx = await contextoBaja(client, form);
  if (typeof ctx === "string") return { error: ctx, ok: "" };
  if (ctx.baja.ambiente !== estado.config.ambiente)
    return {
      error: `La baja se reservó en el ambiente de ${ctx.baja.ambiente} y la conexión actual es de ${estado.config.ambiente}.`,
      ok: "",
    };
  if (ctx.baja.estado !== "preparado")
    return { error: "La baja ya fue enviada. Consulta su estado.", ok: "" };
  const { data: iniciado, error } = await client.rpc("iniciar_envio_baja_cpe", {
    p_id: ctx.baja.id,
  });
  if (error || !iniciado)
    return {
      error:
        "No se pudo iniciar el envío. La baja debe enviarse el mismo día en que se reservó.",
      ok: "",
    };
  const { proveedor } = estado.config;
  const http =
    proveedor === "simulado"
      ? respuestaSimuladaBaja(ctx.cpe)
      : await llamarProveedor(
          estado.config,
          payloadBaja(ctx.cpe, ctx.baja.motivo),
        );
  return registrarBaja(
    ctx,
    interpretarRespuestaBaja(ctx.cpe, http.status, http.body),
    proveedor,
  );
}

export async function consultarBaja(
  _prev: EstadoCpe,
  form: FormData,
): Promise<EstadoCpe> {
  const { client } = await requireAccess(true);
  const estado = leerConfigCpe();
  if (!estado.listo)
    return { error: "La emisión electrónica no está configurada.", ok: "" };
  const ctx = await contextoBaja(client, form);
  if (typeof ctx === "string") return { error: ctx, ok: "" };
  if (ctx.baja.ambiente !== estado.config.ambiente)
    return {
      error: `La baja se reservó en el ambiente de ${ctx.baja.ambiente} y la conexión actual es de ${estado.config.ambiente}.`,
      ok: "",
    };
  if (!["enviando", "pendiente", "incierto"].includes(ctx.baja.estado))
    return { error: "Esta baja no tiene una consulta pendiente.", ok: "" };
  const { proveedor } = estado.config;
  const http =
    proveedor === "simulado"
      ? respuestaSimuladaBaja(ctx.cpe)
      : await llamarProveedor(estado.config, payloadConsultaBaja(ctx.cpe));
  return registrarBaja(
    ctx,
    interpretarRespuestaBaja(ctx.cpe, http.status, http.body),
    proveedor,
  );
}

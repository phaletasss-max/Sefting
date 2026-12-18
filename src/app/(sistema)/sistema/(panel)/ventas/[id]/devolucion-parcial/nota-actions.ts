"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { leerConfigCpe } from "@/lib/sistema/cpe/config";
import { prepararPayloadNcParcial } from "@/lib/sistema/cpe/nota-parcial";
import {
  type Comprobante,
  interpretarRespuesta,
  llamarProveedor,
  payloadConsulta,
  type Respuesta,
  respuestaSimulada,
} from "@/lib/sistema/cpe/pse";
import {
  datosDocumentoVenta,
  ventaParaDocumento,
} from "@/lib/sistema/documentos-venta/desde-venta";
import {
  conSeriesConfiguradas,
  leerParametros,
} from "@/lib/sistema/parametros";

// PT-09.3: nota de crédito parcial de una propuesta de devolución. Los importes vienen de la
// propuesta guardada en la base; el navegador solo elige la propuesta y escribe el motivo.
export type EstadoNotaParcial = { error: string; ok: string };
type Cliente = Awaited<ReturnType<typeof requireAccess>>["client"];
const ruta = (venta: string) => `/sistema/ventas/${venta}/devolucion-parcial`;
const fecha = z.iso.date();
const comprobante = z.object({
  id: z.uuid(),
  serie: z.string(),
  numero: z.number().int().positive(),
  fecha_emision: fecha,
});
const datosNota = z.object({
  venta: z.uuid(),
  solicitud: z.uuid(),
  nota: comprobante.extend({
    tipo: z.literal("nota_credito"),
    estado: z.string(),
    ambiente: z.enum(["pruebas", "produccion"]),
    motivo: z.string(),
  }),
  afectado: comprobante.extend({ tipo: z.enum(["boleta", "factura"]) }),
  ajuste: z.unknown(),
  ids: z.array(z.uuid()).max(100),
  acumulados: z.unknown(),
});
type DatosNota = z.infer<typeof datosNota>;

const error = (texto: string): EstadoNotaParcial => ({ error: texto, ok: "" });

export async function prepararNotaParcial(
  _prev: EstadoNotaParcial,
  form: FormData,
): Promise<EstadoNotaParcial> {
  const { client } = await requireAccess(true);
  const estado = conSeriesConfiguradas(
    leerConfigCpe(),
    await leerParametros(client),
  );
  if (!estado.listo)
    return error("La emisión electrónica no está configurada.");
  const datos = z
    .object({
      venta: z.uuid(),
      solicitud: z.uuid(),
      motivo: z.string().trim().min(3).max(240),
    })
    .safeParse(Object.fromEntries(form));
  if (!datos.success)
    return error("Escribe el motivo de la nota (3 a 240 caracteres).");
  const { data: cpe } = await client
    .from("cpe_ventas_erp")
    .select("tipo")
    .eq("venta_id", datos.data.venta)
    .maybeSingle();
  if (!cpe || (cpe.tipo !== "boleta" && cpe.tipo !== "factura"))
    return error("La venta no tiene boleta ni factura.");
  const { error: e } = await client.rpc("preparar_nota_credito_parcial", {
    p_solicitud: datos.data.solicitud,
    p_ambiente: estado.config.ambiente,
    p_serie: estado.config.seriesNota[cpe.tipo as "boleta" | "factura"],
    p_primer_numero: estado.config.primerNumero,
    p_motivo: datos.data.motivo,
  });
  if (e)
    return error(
      e.code === "22023" || e.code === "42501"
        ? `${e.message}.`
        : "No se pudo reservar la nota de crédito parcial.",
    );
  revalidatePath(ruta(datos.data.venta));
  return {
    error: "",
    ok: "Nota de crédito parcial reservada. Envíala a SUNAT.",
  };
}

async function leerNota(
  client: Cliente,
  form: FormData,
): Promise<DatosNota | string> {
  const id = z.uuid().safeParse(form.get("nota"));
  if (!id.success) return "Nota inválida.";
  const { data, error: e } = await client.rpc(
    "datos_nota_credito_parcial_erp",
    {
      p_id: id.data,
    },
  );
  const datos = datosNota.safeParse(data);
  if (e || !datos.success) return "No se encontró la nota de crédito parcial.";
  return datos.data;
}

async function registrar(
  d: DatosNota,
  r: Respuesta,
  proveedor: "simulado" | "pse",
): Promise<EstadoNotaParcial> {
  const servicio = adminClient();
  if (!servicio)
    return error(
      "Falta la clave de servicio para guardar la respuesta. Consulta el estado cuando esté configurada.",
    );
  const { data: guardada, error: e } = await servicio.rpc(
    "registrar_respuesta_nota_credito_parcial",
    {
      p_id: d.nota.id,
      p_estado: r.estado,
      p_codigo: r.codigo,
      p_mensaje: r.mensaje,
      p_hash: r.hash,
      p_pdf: r.pdf,
      p_xml: r.xml,
      p_cdr: r.cdr,
      p_proveedor: proveedor,
    },
  );
  revalidatePath(ruta(d.venta));
  if (e || guardada !== true)
    return error(
      "El proveedor respondió, pero no se pudo guardar. Usa «Consultar estado» para sincronizar.",
    );
  const titulo = {
    aceptado:
      proveedor === "simulado"
        ? "Nota aceptada en simulación; sin validez fiscal. Ya puedes ejecutar la devolución."
        : "Nota aceptada por SUNAT. Ya puedes ejecutar la devolución.",
    rechazado: "Nota rechazada; puedes preparar otra.",
    pendiente: "Nota pendiente de SUNAT.",
    incierto: "Resultado de la nota por confirmar.",
  }[r.estado];
  return r.estado === "rechazado" || r.estado === "incierto"
    ? error(`${titulo} ${r.mensaje}`)
    : { error: "", ok: `${titulo} ${r.mensaje}` };
}

function verificarAmbiente(d: DatosNota) {
  const estado = leerConfigCpe();
  if (!estado.listo) return "La emisión electrónica no está configurada.";
  if (d.nota.ambiente !== estado.config.ambiente)
    return `La nota se reservó en el ambiente de ${d.nota.ambiente} y la conexión actual es de ${estado.config.ambiente}.`;
  return estado.config;
}

export async function emitirNotaParcial(
  _prev: EstadoNotaParcial,
  form: FormData,
): Promise<EstadoNotaParcial> {
  const { client } = await requireAccess(true);
  const d = await leerNota(client, form);
  if (typeof d === "string") return error(d);
  const config = verificarAmbiente(d);
  if (typeof config === "string") return error(config);
  if (d.nota.estado !== "preparado")
    return error("La nota ya fue enviada. Consulta su estado.");
  const { data } = await client.rpc("documento_venta_erp", {
    p_venta: d.venta,
  });
  const documento = datosDocumentoVenta.safeParse(data);
  if (!documento.success) return error("No se pudo leer la venta.");
  const nota: Comprobante = d.nota;
  // Se arma y concilia el documento antes de marcar el envío: si no cuadra, nada cambia.
  let payload: ReturnType<typeof prepararPayloadNcParcial>;
  try {
    payload = prepararPayloadNcParcial(
      nota,
      d.afectado,
      d.nota.motivo,
      ventaParaDocumento(documento.data, d.afectado.tipo, {
        establecimiento: process.env.CPE_ESTABLECIMIENTO,
      }),
      d.ids,
      d.ajuste,
      d.acumulados,
    );
  } catch (e) {
    return error(
      `La nota no concilia con la venta: ${e instanceof Error ? e.message : "revisa la propuesta"}`,
    );
  }
  const { data: iniciado, error: e } = await client.rpc(
    "iniciar_envio_nota_credito_parcial",
    { p_id: d.nota.id },
  );
  if (e || !iniciado)
    return error(
      "No se pudo iniciar el envío. La nota debe emitirse el mismo día en que se reservó.",
    );
  const http =
    config.proveedor === "simulado"
      ? respuestaSimulada(nota)
      : await llamarProveedor(config, payload);
  return registrar(
    d,
    interpretarRespuesta(nota, http.status, http.body),
    config.proveedor,
  );
}

export async function consultarNotaParcial(
  _prev: EstadoNotaParcial,
  form: FormData,
): Promise<EstadoNotaParcial> {
  const { client } = await requireAccess(true);
  const d = await leerNota(client, form);
  if (typeof d === "string") return error(d);
  const config = verificarAmbiente(d);
  if (typeof config === "string") return error(config);
  if (!["enviando", "pendiente", "incierto"].includes(d.nota.estado))
    return error("Esta nota no tiene una consulta pendiente.");
  const nota: Comprobante = d.nota;
  const http =
    config.proveedor === "simulado"
      ? respuestaSimulada(nota)
      : await llamarProveedor(config, payloadConsulta(nota));
  return registrar(
    d,
    interpretarRespuesta(nota, http.status, http.body),
    config.proveedor,
  );
}

"use server";
import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { generarPdfActa } from "@/lib/sistema/acta-documento";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { generarPdfCompra } from "@/lib/sistema/compra-documento";
import {
  conectarCorreo,
  configCorreo,
  correoValido,
  enviarPdfDocumento,
} from "@/lib/sistema/correo-cotizacion";
import {
  clasesDocumento,
  estadoDocumentoCorreo,
  rutaDocumento,
  type ClaseDocumento,
} from "@/lib/sistema/correos-enviados";
import { filtrosCuenta } from "@/lib/sistema/estado-cuenta-consulta";
import { generarPdfEstadoCuenta } from "@/lib/sistema/estado-cuenta-documento";
import { mensajeBase } from "@/lib/sistema/regimen";

export type EstadoCorreoDocumento = { error?: string; ok?: string };
type Client = Awaited<ReturnType<typeof requireAccess>>["client"];

/** Correo listo, o el motivo por el que no se pudo preparar. */
async function preparar(
  client: Client,
  clase: ClaseDocumento,
  id: string,
  form: FormData,
) {
  if (clase === "orden_compra") {
    const r = await generarPdfCompra(client, id);
    return r.ok
      ? {
          pdf: r.pdf,
          archivo: `orden-compra-OC-${r.numero}.pdf`,
          asunto: `Orden de compra OC-${r.numero} · ${r.empresa}`,
          texto: `Estimados ${r.proveedor}:\n\nAdjuntamos la orden de compra OC-${r.numero} de ${r.empresa}. Por favor, confirmen la recepción y la fecha de entrega.\n\nGracias.`,
        }
      : r.mensaje;
  }
  if (clase === "estado_cuenta") {
    const r = await generarPdfEstadoCuenta(
      client,
      id,
      filtrosCuenta({
        desde: String(form.get("desde") ?? ""),
        hasta: String(form.get("hasta") ?? ""),
      }),
    );
    return r.ok
      ? {
          pdf: r.pdf,
          archivo: "estado-de-cuenta.pdf",
          asunto: `Estado de cuenta · ${r.empresa}`,
          texto: `Estimado(a) ${r.cliente}:\n\nAdjuntamos su estado de cuenta con ${r.empresa}.\n\nSi ya realizó un pago que no aparece, avísenos.\n\nGracias.`,
        }
      : r.mensaje;
  }
  const tipo = clase === "acta_ingreso" ? "ingreso" : "salida";
  const r = await generarPdfActa(client, id, tipo);
  return r.ok
    ? {
        pdf: r.pdf,
        archivo: `acta-${tipo}-${r.placa}.pdf`,
        asunto: `Acta de ${tipo} · ${r.placa}`,
        texto: `Estimado(a) cliente:\n\nAdjuntamos el acta de ${tipo} de su vehículo ${r.placa}.\n\nGracias por su preferencia.`,
      }
    : r.mensaje;
}

/** PT-34.2: envía el PDF de la pantalla al correo registrado del cliente o proveedor. */
export async function enviarCorreoDocumento(
  _previo: EstadoCorreoDocumento,
  form: FormData,
): Promise<EstadoCorreoDocumento> {
  const { client, profile } = await requireAccess();
  const config = configCorreo(process.env);
  if (!config) return { error: "El envío por correo no está habilitado." };
  const d = z
    .object({
      clase: z.enum(clasesDocumento),
      referencia: z.uuid(),
      correo: correoValido,
      confirmacion: z.literal("1"),
    })
    .safeParse(Object.fromEntries(form));
  if (!d.success) return { error: "Confirma el destinatario y el envío." };
  const { clase, referencia, correo } = d.data;
  // La base comprueba también el rol: orden de compra solo administración.
  const q = await client.rpc("estado_correo_documento_erp", {
    p_clase: clase,
    p_referencia: referencia,
  });
  const estado = estadoDocumentoCorreo.safeParse(q.data);
  const sinVerificar = "No se pudo verificar el destinatario.";
  if (q.error) return { error: mensajeBase(q.error, sinVerificar) };
  if (!estado.success) return { error: sinVerificar };
  if (estado.data.impedimento) return { error: `${estado.data.impedimento}.` };
  if (estado.data.correo !== correo)
    return { error: "Cambió el correo registrado; recarga la página." };
  const doc = await preparar(client, clase, referencia, form);
  if (!doc || typeof doc === "string")
    return { error: doc || "No se pudo generar el PDF." };
  if (doc.pdf.length > 5 * 1024 * 1024)
    return { error: "El PDF supera 5 MB; entrégalo por otro medio." };
  if (config.modo === "simulado")
    return {
      ok: `Simulación: se enviaría «${doc.asunto}» a ${correo} (PDF de ${Math.ceil(doc.pdf.length / 1024)} KB). No se envió ningún correo.`,
    };
  const servicio = adminClient();
  if (!servicio)
    return { error: "Falta la clave de servicio para registrar el envío." };
  const conexion = await conectarCorreo(config);
  if (!conexion)
    return {
      error:
        "Gmail no aceptó la conexión. No se envió nada: avisa al administrador.",
    };
  const id = randomUUID();
  const reserva = await servicio.rpc("reservar_correo_documento_servicio", {
    p_id: id,
    p_clase: clase,
    p_referencia: referencia,
    p_actor: profile.id,
    p_correo: correo,
    p_sha256: createHash("sha256").update(doc.pdf).digest("hex"),
  });
  const sinReserva = "No se pudo registrar el envío. No se envió nada.";
  if (reserva.error) return { error: mensajeBase(reserva.error, sinReserva) };
  if (reserva.data !== id) return { error: sinReserva };
  const proveedor = await enviarPdfDocumento(conexion, {
    id,
    to: correo,
    asunto: doc.asunto,
    archivo: doc.archivo,
    text: doc.texto,
    pdf: doc.pdf,
  });
  const fin = await servicio.rpc("resolver_correo_documento_servicio", {
    p_id: id,
    p_proveedor_id: proveedor,
  });
  revalidatePath(rutaDocumento({ clase, referencia }));
  return proveedor && !fin.error && fin.data === true
    ? { ok: "Correo enviado. La entrega depende del buzón del destinatario." }
    : {
        error:
          "No se pudo confirmar el envío. No lo repitas: el administrador lo revisa en Configuración → Correos enviados.",
      };
}

export async function guardarCorreoProveedor(
  _previo: EstadoCorreoDocumento,
  form: FormData,
): Promise<EstadoCorreoDocumento> {
  const { client } = await requireAccess(true);
  const d = z
    .object({
      proveedor: z.uuid(),
      compra: z.uuid(),
      correo: z.string().trim().toLowerCase().pipe(correoValido),
    })
    .safeParse(Object.fromEntries(form));
  if (!d.success) return { error: "Escribe un correo válido." };
  const { error } = await client.rpc("definir_correo_proveedor_erp", {
    p_id: d.data.proveedor,
    p_correo: d.data.correo,
  });
  if (error)
    return { error: mensajeBase(error, "No se pudo guardar el correo.") };
  revalidatePath(`/sistema/compras/${d.data.compra}`);
  return { ok: "Correo del proveedor guardado." };
}

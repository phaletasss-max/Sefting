"use server";

import { createHash, randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminClient } from "@/lib/sistema/admin";
import { requireAccess } from "@/lib/sistema/auth";
import { bucketFiscal, rutaFiscal } from "@/lib/sistema/cpe/archivo-fiscal";
import {
  conectarCorreo,
  configCorreo,
  correoValido,
  enviarPdfComprobante,
} from "@/lib/sistema/correo-cotizacion";
import { generarPdfVenta } from "@/lib/sistema/documentos-venta/pdf-servidor";

export type EstadoCorreoComprobante = { error: string; ok: string };
const error = (texto: string): EstadoCorreoComprobante => ({
  error: texto,
  ok: "",
});

/** PT-26.3: envía la boleta o factura aceptada al correo registrado del cliente. */
export async function enviarCorreoComprobante(
  _prev: EstadoCorreoComprobante,
  form: FormData,
): Promise<EstadoCorreoComprobante> {
  const { client, profile } = await requireAccess();
  if (profile.rol !== "admin" && profile.rol !== "caja")
    return error("Acceso denegado.");
  const config = configCorreo(process.env),
    servicio = adminClient();
  if (!config) return error("El envío por correo no está habilitado.");
  const d = z
    .object({
      venta: z.uuid(),
      correo: correoValido,
      confirmacion: z.literal("1"),
    })
    .safeParse(Object.fromEntries(form));
  if (!d.success)
    return error("Confirma el destinatario registrado y el envío.");
  const [cpe, estado] = await Promise.all([
    client
      .from("cpe_ventas_erp")
      .select("id,tipo,estado,serie,numero,proveedor")
      .eq("venta_id", d.data.venta)
      .maybeSingle(),
    client.rpc("estado_correo_comprobante_erp", { p_venta: d.data.venta }),
  ]);
  if (cpe.error || !cpe.data || cpe.data.estado !== "aceptado")
    return error("Solo se envía un comprobante aceptado por SUNAT.");
  const tipo = cpe.data.tipo as "boleta" | "factura";
  if (
    estado.error ||
    (estado.data as { correo?: string } | null)?.correo !== d.data.correo
  )
    return error("Cambió el correo del cliente; recarga la página.");
  const r = await generarPdfVenta(client, d.data.venta, tipo, "a4");
  // Emitido en el portal de SUNAT: se envía la copia oficial, nunca el borrador del ERP.
  if (r.ok && cpe.data.proveedor === "manual") {
    const oficial = await client.storage
      .from(bucketFiscal)
      .download(rutaFiscal("cpe", cpe.data.id, "pdf"));
    if (oficial.error || !oficial.data)
      return error("Sube primero el PDF que descargaste de SUNAT.");
    r.pdf = new Uint8Array(await oficial.data.arrayBuffer());
  }
  if (!r.ok)
    return error(r.mensaje ?? "No se pudo generar el PDF del comprobante.");
  if (!r.numeracion) return error("El comprobante no tiene numeración.");
  const numeracion = r.numeracion;
  if (r.pdf.length > 5 * 1024 * 1024)
    return error("PDF fuera del límite de envío.");
  const nombre =
    tipo === "factura" ? "factura electrónica" : "boleta de venta electrónica";
  const texto = `Estimado(a) ${r.cliente}:\n\nAdjuntamos su ${nombre} ${numeracion}.\n\nGracias por su preferencia.`;
  // Modo simulado: todo verificado (comprobante, destinatario y PDF), sin reservar ni enviar.
  if (config.modo === "simulado")
    return {
      error: "",
      ok: `Simulación: se enviaría la ${nombre} ${numeracion} a ${d.data.correo}${config.copia ? ` con copia a ${config.copia}` : ""} (PDF de ${Math.ceil(r.pdf.length / 1024)} KB). No se envió ningún correo.`,
    };
  if (!servicio)
    return error("Falta la clave de servicio para registrar el envío.");
  const conexion = await conectarCorreo(config);
  if (!conexion)
    return error(
      "Gmail no aceptó la conexión. No se envió nada: avisa al administrador.",
    );
  const id = randomUUID(),
    sha = createHash("sha256").update(r.pdf).digest("hex");
  const reserva = await servicio.rpc("reservar_correo_comprobante_servicio", {
    p_id: id,
    p_venta: d.data.venta,
    p_actor: profile.id,
    p_correo: d.data.correo,
    p_sha256: sha,
  });
  if (reserva.error || reserva.data !== id)
    return error(
      reserva.error?.code === "22023"
        ? `${reserva.error.message}.`
        : "No se reservó el envío. Revisa el estado antes de intentarlo de nuevo.",
    );
  const proveedor = await enviarPdfComprobante(conexion, {
    id,
    to: d.data.correo,
    numeracion: numeracion,
    tipo,
    text: texto,
    pdf: r.pdf,
  });
  const fin = await servicio.rpc("resolver_correo_comprobante_servicio", {
    p_id: id,
    p_proveedor_id: proveedor,
  });
  revalidatePath(`/sistema/ventas/${d.data.venta}`);
  if (fin.error || fin.data !== true)
    return error("Resultado pendiente de conciliación. No repitas el envío.");
  return proveedor
    ? {
        error: "",
        ok: "El proveedor aceptó el correo; la entrega no está confirmada.",
      }
    : error(
        "Resultado incierto. Revisa el proveedor antes de volver a enviarlo.",
      );
}

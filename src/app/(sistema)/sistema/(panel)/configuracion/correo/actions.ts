"use server";
import { randomUUID } from "node:crypto";
import { requireAccess } from "@/lib/sistema/auth";
import { conectarCorreo, configCorreo } from "@/lib/sistema/correo-cotizacion";
import { enviarGmail } from "@/lib/sistema/gmail";

export type EstadoPrueba = { error: string; ok?: string };

/** Envía un correo de prueba a la misma cuenta conectada; nunca a un cliente. */
export async function probarGmail(): Promise<EstadoPrueba> {
  await requireAccess(true);
  const config = configCorreo(process.env);
  if (config?.modo !== "gmail") return { error: "Gmail no está configurado." };
  const lista = await conectarCorreo(config);
  if (lista?.modo !== "gmail" || !lista.token)
    return {
      error:
        "Google rechazó la conexión o no respondió. Si continúa, vuelve a autorizar la cuenta.",
    };
  const enviado = await enviarGmail(lista.token, {
    id: randomUUID(),
    from: config.from,
    to: config.from,
    asunto: "Prueba de conexión del ERP",
    texto: "La conexión con Gmail funciona. No hace falta responder.",
  });
  return enviado
    ? { error: "", ok: `Gmail aceptó la prueba. Revisa ${config.from}.` }
    : { error: "Gmail no confirmó el envío. Revisa la carpeta Enviados." };
}

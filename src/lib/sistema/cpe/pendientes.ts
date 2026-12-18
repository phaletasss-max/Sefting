import { timingSafeEqual, createHash } from "node:crypto";
import { z } from "zod";
import { interpretarRespuesta, interpretarRespuestaBaja, llamarProveedor, payloadConsulta, payloadConsultaBaja, type Comprobante, type Respuesta, type RespuestaBaja } from "./pse.ts";
import type { ConfigCpe } from "./config.ts";

export const pendientesFiscales = z.array(z.object({
  id: z.uuid(), tipo: z.enum(["boleta","factura","nota_credito"]), serie: z.string().regex(/^[BF][A-Z0-9]{3}$/),
  numero: z.number().int().positive().max(99999999), fecha_emision: z.iso.date(),
  actualizada: z.string(),
})).max(3);
export function autorizadoCron(header: string | null, secreto: string | undefined) {
  if (!secreto || secreto.length < 32 || !header) return false;
  const hash=(s:string)=>createHash("sha256").update(s).digest();
  return timingSafeEqual(hash(header),hash("Bearer "+secreto));
}

// Una consulta fallida no demuestra rechazo fiscal. Nunca se invoca generar_comprobante.
export async function consultarPendiente(config: ConfigCpe, cpe: Comprobante, transporte: typeof fetch = fetch): Promise<Respuesta> {
  if (config.proveedor !== "pse") throw Error("Consulta automática solo para PSE real.");
  const {status,body}=await llamarProveedor(config,payloadConsulta(cpe),transporte);
  const r=interpretarRespuesta(cpe,status,body);
  if (status < 200 || status >= 300 || r.estado === "incierto")
    return {estado:"incierto",codigo:null,mensaje:"Consulta sin confirmación fiscal. No reenviar automáticamente.",hash:null,pdf:null,xml:null,cdr:null};
  return r;
}

/** Bajas en curso en el proveedor (PT-14.2): el comprobante afectado, para consultar su baja. */
export const bajasPendientes = z.array(z.object({
  id: z.uuid(), tipo: z.enum(["boleta","factura"]), serie: z.string().regex(/^[BF][A-Z0-9]{3}$/),
  numero: z.number().int().positive().max(99999999), fecha_emision: z.iso.date(),
  actualizada: z.string(),
})).max(3);

// Solo consulta la baja; nunca invoca generar_anulacion. Sin confirmación, queda «incierto».
export async function consultarBajaPendiente(config: ConfigCpe, cpe: Comprobante, transporte: typeof fetch = fetch): Promise<RespuestaBaja> {
  if (config.proveedor !== "pse") throw Error("Consulta automática solo para PSE real.");
  const {status,body}=await llamarProveedor(config,payloadConsultaBaja(cpe),transporte);
  const r=interpretarRespuestaBaja(cpe,status,body);
  if (status < 200 || status >= 300 || r.estado === "incierto")
    return {estado:"incierto",codigo:null,mensaje:"Consulta de baja sin confirmación fiscal. No reenviar automáticamente.",ticket:r.ticket,xml:null,cdr:null};
  return r;
}

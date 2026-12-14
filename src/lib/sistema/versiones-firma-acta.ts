import {z} from "zod";
import {datosActaVisita} from "./actas.ts";
const foto=z.object({id:z.uuid(),momento:z.enum(["ingreso","salida"]),tipo:z.string(),ruta:z.string(),bytes:z.number().int().positive(),nota:z.string().nullable(),registrada:z.string()});
export const versionesFirmaActa=z.array(z.object({
 firma_id:z.uuid(),acta_id:z.uuid(),registrada:z.string(),contexto:datosActaVisita,
 firma:z.object({id:z.uuid(),firmante:z.enum(["cliente","taller"]),nombre:z.string(),documento:z.string().nullable(),calidad:z.string(),ruta:z.string(),bytes:z.number().int().positive(),registrada:z.string(),registrada_por:z.uuid()}),
 fotos:z.array(foto),
 referencias:z.object({acta:z.uuid(),orden:z.string().nullable(),cotizacion:z.string().nullable(),version_cotizacion:z.number().nullable(),cotizacion_id:z.uuid().nullable(),detalle_entrega:z.unknown().optional()}),
 anulada:z.string().nullable(),motivo_anulacion:z.string().nullable(),
}).refine(v=>v.firma.id===v.firma_id&&v.referencias.acta===v.acta_id&&v.contexto.actas.length===1)).max(50);

/** Metadatos agrupados de archivo; nunca incluye los bytes del PDF. */
export const archivosVersionesFirmaActa=z.array(z.object({
 firma:z.uuid(),
 sha256:z.string().regex(/^[a-f0-9]{64}$/).nullable(),
 registrada:z.string().nullable(),
 bytes:z.number().int().positive().nullable(),
 anulada:z.string().nullable(),
})).max(50);

/** Una copia solo se puede descargar si la firma sigue vigente y el archivo está íntegro. */
export function archivoFirmaDescargable(
 archivo: {sha256:string|null;bytes:number|null;anulada:string|null},
 firmaAnulada: string|null,
): boolean {
 return Boolean(archivo.sha256&&archivo.bytes!==null&&archivo.bytes>0&&!archivo.anulada&&!firmaAnulada);
}

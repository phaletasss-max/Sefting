"use server";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireAccess } from "@/lib/sistema/auth";
import { adminClient } from "@/lib/sistema/admin";
import { bucketFiscal, tipoFiscal, formatoFiscal, rutaFiscal, recuperarArchivoFiscal } from "@/lib/sistema/cpe/archivo-fiscal";

export async function archivarFiscal(_prev: {error:string;ok:string}, form: FormData) {
  const { client } = await requireAccess(true);
  const d = z.object({ venta: z.uuid(), tipo: tipoFiscal, formato: formatoFiscal }).safeParse(Object.fromEntries(form));
  if (!d.success) return { error: "Solicitud inválida.", ok: "" };
  const { venta,tipo,formato } = d.data;
  const r = await client.from(tipo === "cpe" ? "cpe_ventas_erp" : "notas_credito_erp")
    .select("id,estado,proveedor,pdf,xml,cdr").eq("venta_id",venta).maybeSingle();
  if (r.error || !r.data || r.data.estado !== "aceptado" || r.data.proveedor !== "pse")
    return {error:"Solo se archivan documentos aceptados de un proveedor real.",ok:""};
  const servicio = adminClient();
  if (!servicio) return {error:"Falta configurar el almacenamiento del servidor.",ok:""};
  const ruta = rutaFiscal(tipo,r.data.id,formato);
  const bucket = servicio.storage.from(bucketFiscal);
  const anterior = await bucket.download(ruta);
  if (!anterior.error && anterior.data) return {error:"",ok:"El archivo ya está guardado; no se sobrescribe."};
  const url = r.data[formato];
  if (typeof url !== "string" || !url) return {error:"El proveedor no devolvió este enlace.",ok:""};
  try {
    const bytes = await recuperarArchivoFiscal(url,formato,process.env.CPE_ARCHIVOS_ORIGENES);
    const subida = await bucket.upload(ruta,bytes,{contentType:"application/octet-stream",upsert:false});
    if (subida.error) return {error:"No se pudo guardar. Verifica si ya existe y revisa Storage.",ok:""};
  } catch {
    return {error:"No se pudo recuperar un archivo válido del origen autorizado. Revisa la configuración del proveedor.",ok:""};
  }
  revalidatePath("/sistema/ventas/"+venta);
  return {error:"",ok:"Copia original guardada. No se ha emitido ningún comprobante."};
}

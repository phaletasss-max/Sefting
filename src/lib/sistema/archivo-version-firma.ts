import {createHash} from "node:crypto";
import {PDFDocument,StandardFonts,rgb} from "pdf-lib";
import {z} from "zod";
import {renderActa} from "./actas-pdf.ts";
import {fotoParaPdf,procesarFirma} from "./evidencias-servidor.ts";
import type {EvidenciaPdf,FotoPdf} from "./evidencias-pdf.ts";
import {rutaFotoValida,vistasEvidencia} from "./evidencias.ts";
import type {versionesFirmaActa} from "./versiones-firma-acta.ts";
export const maxArchivoFirma=2*1024*1024;
export const huella=(b:Uint8Array)=>createHash("sha256").update(b).digest("hex");
export const archivoFirma=z.object({firma:z.uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/),registrada:z.string(),bytes:z.number().int().min(5).max(maxArchivoFirma),anulada:z.string().nullable(),pdf:z.string().max(2796204).nullable()});
export async function reconstruirVersionFirma(v:z.infer<typeof versionesFirmaActa>[number],leer:(ruta:string)=>Promise<Uint8Array|null>,fecha:Date){
 if(v.anulada||v.fotos.length>30||v.fotos.reduce((n,f)=>n+f.bytes,0)>48*1024*1024)throw Error("Versión anulada o evidencias fuera del límite");
 if(!/^vehiculo\/[a-f0-9-]{36}\/firma-[a-f0-9-]{36}\.png$/.test(v.firma.ruta))throw Error("Referencia de firma inválida");
 const png=await leer(v.firma.ruta);
 if(!png||png.length!==v.firma.bytes||!(await procesarFirma(png)).ok)throw Error("Firma no verificable");
 const fotos:FotoPdf[]=[];
 const hashes:Record<string,string>={};
 for(const f of v.fotos){
  if(!rutaFotoValida.test(f.ruta)||f.ruta.split("/")[1]!==v.firma.ruta.split("/")[1]||!vistasEvidencia.some(([k])=>k===f.tipo))throw Error("Referencia de foto inválida");
  const b=await leer(f.ruta);
  if(!b||b.length!==f.bytes)throw Error("Evidencia no verificable");
  const jpg=await fotoParaPdf(b);
  fotos.push({momento:f.momento,tipo:f.tipo as FotoPdf["tipo"],nota:f.nota,jpg});
  hashes[f.id]=huella(b);
 }
 const ev:EvidenciaPdf={firmas:{[v.firma.firmante]:{png,nombre:v.firma.nombre,registrada:v.firma.registrada}},fotos};
 const datos=structuredClone(v.contexto);
 datos.aviso_trabajos="Copia reconstruida desde los datos conservados al registrar esta firma.";
 if(datos.orden&&v.referencias.orden)datos.orden.codigo=v.referencias.orden;
 const original=await PDFDocument.load(await renderActa(datos,datos.actas[0].tipo,null,false,ev));
 const doc=await PDFDocument.create();
 const font=await doc.embedFont(StandardFonts.Helvetica),bold=await doc.embedFont(StandardFonts.HelveticaBold);
 const p=doc.addPage([595.28,841.89]);
 p.drawText("COPIA HISTÓRICA RECONSTRUIDA",{x:38,y:780,font:bold,size:18,color:rgb(.25,.08,.12)});
 const lines=["No es el PDF original mostrado antes de firmar.","Representa una sola firma registrada, no una firma criptográfica.","Los datos proceden del contexto conservado en ese evento.","Las imágenes se comprobaron al reconstruir, no al firmar.","El logo histórico no se conserva; se omite para no atribuir otro.","Consulta el estado vigente de la firma en el ERP.","Firma: "+v.firma_id,"Acta: "+v.acta_id,"Registrada: "+v.firma.registrada,"Reconstruida: "+fecha.toISOString(),"Las anulaciones posteriores no modifican esta copia."];
 lines.forEach((s,i)=>p.drawText(s,{x:38,y:737-i*24,font,size:10}));
 for(const page of await doc.copyPages(original,original.getPageIndices()))doc.addPage(page);
 doc.setTitle("Copia histórica reconstruida de acta");doc.setCreationDate(fecha);doc.setModificationDate(fecha);
 const pdf=await doc.save();
 if(pdf.length>maxArchivoFirma)throw Error("PDF supera límite de archivo");
 return {pdf,sha256:huella(pdf),manifiesto:{firma:huella(png),fotos:hashes}};
}

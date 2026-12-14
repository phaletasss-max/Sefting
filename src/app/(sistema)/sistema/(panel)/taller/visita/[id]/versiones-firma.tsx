import type {SupabaseClient} from "@supabase/supabase-js";
import {versionesFirmaActa,archivosVersionesFirmaActa} from "@/lib/sistema/versiones-firma-acta";
import {ArchivarFirma} from "./archivo-firma-form";
import {dateTime} from "@/lib/sistema/taller";
export async function VersionesFirmaActa({client,visita,tipo,admin}:{client:SupabaseClient;visita:string;tipo:"ingreso"|"salida";admin:boolean}){
 const [q,archivosQuery]=await Promise.all([
  client.rpc("versiones_firma_acta_erp",{p_visita:visita,p_tipo:tipo}),
  client.rpc("archivos_versiones_firma_acta_erp",{p_visita:visita,p_tipo:tipo}),
 ]);
 const r=versionesFirmaActa.safeParse(q.data);
 const archivos=archivosVersionesFirmaActa.safeParse(archivosQuery.data);
 const archivosConsistentes=archivos.success&&r.success&&archivos.data.length===r.data.length&&r.data.every(v=>archivos.data.some(a=>a.firma===v.firma_id));
 return <section className="space-y-2">
 <h3>Historial de datos al registrar firmas</h3>
 <p className="erp-muted">Cada registro conserva el contexto y las referencias de fotos de esa firma. No es un PDF archivado ni una firma criptográfica. Las anulaciones permanecen visibles.</p>
 {q.error||!r.success||r.data.some(v=>v.contexto.visita.id!==visita||v.contexto.actas[0].tipo!==tipo)?<p role="alert">No se pudo verificar el historial.</p>:r.data.length===0?<p>Sin versiones conservadas. Las firmas anteriores a esta función no se reconstruyen.</p>:r.data.map(v=>{
  const a=archivosConsistentes?archivos.data.find(x=>x.firma===v.firma_id):undefined;
  return <details key={v.firma_id} className="erp-panel p-3">
   <summary>{dateTime.format(new Date(v.registrada))} · {v.firma.firmante==="cliente"?"Cliente":"Taller"} · {v.anulada?"Anulada":"Vigente"}</summary>
   <p>{v.firma.nombre} · {v.firma.calidad}</p>
   {v.motivo_anulacion&&<p>Motivo de anulación: {v.motivo_anulacion}</p>}
   <p>Cliente registrado: {v.contexto.cliente.nombre} · vehículo: {v.contexto.vehiculo.placa} {v.contexto.vehiculo.marca} {v.contexto.vehiculo.modelo}</p>
   <p>Empresa: {v.contexto.empresa?.nombre??"No registrada"} · RUC {v.contexto.empresa?.ruc??"No registrado"}</p>
   <p>OT: {v.referencias.orden??"No registrada"} · Cotización: {v.referencias.cotizacion??"No registrada"}{v.referencias.version_cotizacion!==null?" / versión "+v.referencias.version_cotizacion:""}</p>
   <p>Fotos referenciadas: {v.fotos.length} · líneas de entrega conservadas: {v.contexto.trabajos.length}</p>
   <p className="break-all text-sm">Referencia de firma: {v.firma_id}</p>
   {!archivosConsistentes?<p role="alert">No se pudo verificar el estado del archivo histórico.</p>:a?.sha256?<><p>SHA-256: <code className="break-all">{a.sha256}</code> · {a.bytes} bytes</p>{!a.anulada&&<a className="underline" href={"/sistema/documento/firma/"+v.firma_id}>Descargar copia histórica</a>}</>:admin&&!v.anulada?<ArchivarFirma firma={v.firma_id} visita={visita} tipo={tipo}/>:<p className="erp-muted">Sin copia histórica archivada.</p>}
  </details>
 })}
 </section>;
}

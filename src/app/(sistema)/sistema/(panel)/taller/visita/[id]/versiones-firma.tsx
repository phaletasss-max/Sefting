import type {SupabaseClient} from "@supabase/supabase-js";
import {versionesFirmaActa} from "@/lib/sistema/versiones-firma-acta";
import {ArchivarFirma} from "./archivo-firma-form";
import {archivoFirma} from "@/lib/sistema/archivo-version-firma";
import {dateTime} from "@/lib/sistema/taller";
export async function VersionesFirmaActa({client,visita,tipo,admin}:{client:SupabaseClient;visita:string;tipo:"ingreso"|"salida";admin:boolean}){
 const q=await client.rpc("versiones_firma_acta_erp",{p_visita:visita,p_tipo:tipo});
 const r=versionesFirmaActa.safeParse(q.data);
 const archivos=r.success?await Promise.all(r.data.map(async v=>({id:v.firma_id,q:await client.rpc("archivo_version_firma_erp",{p_firma:v.firma_id,p_contenido:false})}))):[];
 return <section className="space-y-2">
 <h3>Historial de datos al registrar firmas</h3>
 <p className="erp-muted">Cada registro conserva el contexto y las referencias de fotos de esa firma. No es un PDF archivado ni una firma criptográfica. Las anulaciones permanecen visibles.</p>
 {q.error||!r.success||r.data.some(v=>v.contexto.visita.id!==visita||v.contexto.actas[0].tipo!==tipo)?<p role="alert">No se pudo verificar el historial.</p>:r.data.length===0?<p>Sin versiones conservadas. Las firmas anteriores a esta función no se reconstruyen.</p>:r.data.map(v=>{const a=archivos.find(x=>x.id===v.firma_id)?.q;const p=archivoFirma.safeParse(a?.data);return <details key={v.firma_id} className="erp-panel p-3">
 <summary>{dateTime.format(new Date(v.registrada))} · {v.firma.firmante==="cliente"?"Cliente":"Taller"} · {v.anulada?"Anulada":"Vigente"}</summary>
 <p>{v.firma.nombre} · {v.firma.calidad}</p>
 {v.motivo_anulacion&&<p>Motivo de anulación: {v.motivo_anulacion}</p>}
 <p>Cliente registrado: {v.contexto.cliente.nombre} · vehículo: {v.contexto.vehiculo.placa} {v.contexto.vehiculo.marca} {v.contexto.vehiculo.modelo}</p>
 <p>Empresa: {v.contexto.empresa?.nombre??"No registrada"} · RUC {v.contexto.empresa?.ruc??"No registrado"}</p>
 <p>OT: {v.referencias.orden??"No registrada"} · Cotización: {v.referencias.cotizacion??"No registrada"}{v.referencias.version_cotizacion!==null?" / versión "+v.referencias.version_cotizacion:""}</p>
 <p>Fotos referenciadas: {v.fotos.length} · líneas de entrega conservadas: {v.contexto.trabajos.length}</p>
 <p className="break-all text-sm">Referencia de firma: {v.firma_id}</p>
 {a?.error?<p>No se pudo verificar el archivo.</p>:p.success?<><p>SHA-256: <code className="break-all">{p.data.sha256}</code></p>{!p.data.anulada&&<a className="underline" href={"/sistema/documento/firma/"+v.firma_id}>Descargar copia histórica</a>}</>:a?.data===null&&admin&&!v.anulada?<ArchivarFirma firma={v.firma_id} visita={visita} tipo={tipo}/>:null}
 </details>})}
 </section>;
}

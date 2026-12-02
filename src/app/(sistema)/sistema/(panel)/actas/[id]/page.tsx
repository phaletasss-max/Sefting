import Link from "next/link";
import {notFound} from "next/navigation";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {dateTime} from "@/lib/sistema/taller";
import {saveAct,closeAct,uploadEvidence} from "../actions";
export default async function Act({params,searchParams}:{params:Promise<{id:string}>;searchParams:Promise<{error?:string}>}){
 const {client,profile}=await requireAccess();const id=z.uuid().safeParse((await params).id);
 if(!id.success||profile.rol==="mecanico")notFound();
 const [r,e]=await Promise.all([client.from("actas").select("*").eq("id",id.data).maybeSingle(),client.from("acta_evidencias").select("id,clase,objeto,estado,fecha").eq("acta_id",id.data).order("fecha")]);
 const a=r.data;if(!a)notFound();
 const writable=["admin","vendedor"].includes(profile.rol)&&!a.cerrada_en;
 const files=await Promise.all((e.data??[]).map(async item=>({ ...item, url:item.estado==="lista"?(await client.storage.from("actas-privadas").createSignedUrl(item.objeto,300)).data?.signedUrl:undefined})));
 const checklist=a.checklist as Record<string,string>;
 return <><Link className="underline" href={"/sistema/taller/visita/"+a.visita_id}>Volver a visita</Link><h1>Acta de {a.tipo} · {a.correlativo}</h1><p>{dateTime.format(new Date(a.registrada))} · {a.kilometraje} km · {a.cerrada_en?"Cerrada":"Borrador"}</p><a className="underline" href={"/sistema/documento/"+a.tipo+"/"+a.visita_id}>Descargar PDF</a>
 {(await searchParams).error&&<p className="erp-notice" role="alert">No se pudo completar. Revisa el checklist, conformidad, foto y firma, tipo de archivo y tamaño.</p>}
 <section className="erp-panel erp-card"><h2>Inspección y conformidad</h2><p>{a.observaciones}</p>
 {writable?<form action={saveAct} className="erp-form erp-fields"><input type="hidden" name="id" value={a.id}/>{["carroceria","interior","accesorios","documentacion"].map(k=><label key={k}>{k}<select name={k} defaultValue={checklist[k]??""} required><option value="">Seleccionar</option><option value="conforme">Conforme</option><option value="observado">Observado</option><option value="no_aplica">No aplica</option></select></label>)}<label>Condición del vehículo<textarea required name="condicion" minLength={2} maxLength={2000} defaultValue={a.condicion}/></label><label>Nombre del firmante<input required name="firmante" maxLength={120} defaultValue={a.firmante??""}/></label><label><input type="checkbox" name="conformidad" defaultChecked={a.conformidad}/> Conformidad registrada</label><button className="btn">Guardar acta</button></form>:<><p>{a.condicion}</p><p>Firmante: {a.firmante??"No registrado"}</p>{Object.entries(checklist).map(([k,v])=><p key={k}>{k}: {v}</p>)}<p>Conformidad: {a.conformidad?"Sí":"No"}</p></>}
 </section><section className="erp-panel erp-card"><h2>Evidencias privadas</h2>{files.map(f=><p key={f.id}>{f.clase} · {f.estado} {f.url&&<a className="underline" href={f.url} target="_blank" rel="noreferrer">Abrir (5 min)</a>}</p>)}{e.error&&<p role="alert">No se pudieron consultar evidencias.</p>}
 {writable&&<form action={uploadEvidence} className="erp-form erp-fields"><input type="hidden" name="id" value={a.id}/><label>Tipo<select name="clase"><option value="foto">Fotografía</option><option value="firma">Firma</option></select></label><label>Archivo JPEG, PNG o WebP (máximo 3 MB)<input type="file" name="archivo" required accept="image/jpeg,image/png,image/webp"/></label><button className="btn">Subir evidencia</button></form>}</section>
 {writable&&<form action={closeAct} className="erp-panel erp-card"><input type="hidden" name="id" value={a.id}/><p>Al cerrar, el acta se vuelve inmutable. Se requiere foto y firma verificadas.</p><button className="btn">Cerrar acta</button></form>}</>;
}

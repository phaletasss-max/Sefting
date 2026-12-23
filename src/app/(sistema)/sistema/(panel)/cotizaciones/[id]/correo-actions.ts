"use server";
import {randomUUID,createHash} from "node:crypto";
import {z} from "zod";
import {requireAccess} from "@/lib/sistema/auth";
import {adminClient} from "@/lib/sistema/admin";
import {conectarCorreo,configCorreo,correoValido,enviarPdfCotizacion} from "@/lib/sistema/correo-cotizacion";
import {respuestaPdfCotizacion} from "@/lib/sistema/pdf-cotizacion-servidor";
import {armarMensaje} from "@/lib/sistema/plantillas";
import {hoyLima} from "@/lib/sistema/seguimiento-cotizaciones";
import {revalidatePath} from "next/cache";
export async function enviarCorreoCotizacion(_prev:{mensaje:string},form:FormData){
 const {client,profile}=await requireAccess(true);
 const config=configCorreo(process.env),servicio=adminClient();
 if(!config||!servicio)return {mensaje:"Correo transaccional no habilitado."};
 const d=z.object({id:z.uuid(),correo:correoValido,confirmacion:z.literal("1")}).safeParse(Object.fromEntries(form));
 if(!d.success)return {mensaje:"Confirma el destinatario registrado y el envío."};
 const q=await client.from("cotizaciones_erp").select("id,codigo,version,revision,cliente_id,estado,vence,presupuesto_global,reemplazada_por,moneda").eq("id",d.data.id).maybeSingle();
 const c=q.data;
 if(q.error||!c||!c.cliente_id||c.estado!=="enviada"||c.vence<hoyLima()||c.presupuesto_global||c.reemplazada_por||c.moneda!=="PEN")return {mensaje:"Solo se envía una cotización vigente registrada en soles."};
 const [cl,plantilla]=await Promise.all([client.from("clientes").select("nombre,correo").eq("id",c.cliente_id).maybeSingle(),
 client.from("plantillas_mensaje").select("cuerpo").eq("clave","cotizacion_lista").maybeSingle()]);
 if(cl.error||plantilla.error||!cl.data||cl.data.correo!==d.data.correo||!plantilla.data)return {mensaje:"Verifica el contacto y la plantilla de cotización."};
 // Mismo generador que la descarga autenticada; sin HTTP interno ni enlace con credenciales.
 const res=await respuestaPdfCotizacion(new Request("https://sefting.invalid/pdf"),{params:Promise.resolve({id:c.id})});
 if(!res.ok||res.headers.get("content-type")!=="application/pdf")return {mensaje:"No se pudo verificar el PDF de la cotización."};
 const pdf=new Uint8Array(await res.arrayBuffer());
 if(pdf.length<5||pdf.length>5*1024*1024)return {mensaje:"PDF fuera del límite de envío."};
 const texto=armarMensaje(plantilla.data.cuerpo,{cliente:cl.data.nombre})+"\n\nAdjuntamos la cotización "+c.codigo+" · versión "+c.version+".";
 // Modo simulado: todo verificado (versión, contacto, plantilla y PDF), pero no se reserva ni envía.
 if(config.modo==="simulado")return {mensaje:"Simulación: se enviaría a "+d.data.correo+(config.copia?" con copia a "+config.copia:"")+" el PDF de "+Math.ceil(pdf.length/1024)+" KB ("+texto.length+" caracteres de mensaje). No se envió ningún correo."};
 const conexion=await conectarCorreo(config);
 if(!conexion)return {mensaje:"Gmail no aceptó la conexión. No se envió nada: revisa Configuración → Correo."};
 const id=randomUUID(),sha=createHash("sha256").update(pdf).digest("hex");
 const reserva=await servicio.rpc("reservar_correo_cotizacion_servicio",{p_id:id,p_cotizacion:c.id,p_actor:profile.id,p_revision:c.revision,p_correo:d.data.correo,p_sha256:sha});
 if(reserva.error||reserva.data!==id)return {mensaje:"No se reservó el envío. La versión o contacto puede haber cambiado, o ya existe un intento."};
 const proveedor=await enviarPdfCotizacion(conexion,{id,to:d.data.correo,codigo:c.codigo,version:c.version,text:texto,pdf});
 const fin=await servicio.rpc("resolver_correo_cotizacion_servicio",{p_id:id,p_proveedor_id:proveedor});
 revalidatePath("/sistema/cotizaciones/"+c.id);
 if(fin.error||fin.data!==true)return {mensaje:"Resultado pendiente de conciliación. No repitas el envío."};
 return {mensaje:proveedor?"Proveedor aceptó el correo; entrega no confirmada.":"Resultado incierto. Revisa el proveedor antes de cualquier nuevo envío."};
}

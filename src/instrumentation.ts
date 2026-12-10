/** PT-18.4: registro mínimo y aviso opcional sin contenido de cliente. */
import { eventoErrorServidor } from "./lib/sistema/registro-errores";
import { notificarErrorServidor } from "./lib/sistema/alerta-errores";
export async function onRequestError(
 error:unknown,solicitud:{path:string;method:string},
 contexto:{routerKind:string;routePath:string;routeType:string},
){
 const evento=eventoErrorServidor(error,solicitud,contexto);
 console.error("[sefting-error] "+JSON.stringify(evento));
 const resultado=await notificarErrorServidor(evento);
 if(resultado==="fallido") console.warn("[sefting-alerta] No se confirmó recepción de aviso.");
}

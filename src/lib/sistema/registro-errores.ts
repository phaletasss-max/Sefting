/** PT-18.4: eventos operativos sin mensajes de excepción ni URL de la solicitud. */
const metodos=new Set(["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS"]);
const tipos=new Set(["render","route","action","middleware","proxy"]);
const nombres=new Set(["Error","TypeError","RangeError","SyntaxError","ReferenceError","AbortError","TimeoutError"]);
export type EventoError = {
 nivel:"error"; ruta:string; tipo:string; metodo:string; nombre:string;
};
export function eventoErrorServidor(
 error:unknown,
 solicitud:{path:string;method:string},
 contexto:{routerKind:string;routePath:string;routeType:string},
):EventoError {
 // Next aporta la plantilla estática (no el path real); restringir sus caracteres y longitud.
 const plantilla=contexto.routePath;
 const ruta=typeof plantilla==="string"&&plantilla.length<=160&&/^\/(?:[a-zA-Z_()\[\]./-]+)?$/.test(plantilla)&&!/[a-f0-9]{8}-[a-f0-9]{4}/i.test(plantilla)?plantilla:"(ruta no disponible)";
 const nombre=error instanceof Error&&nombres.has(error.name)?error.name:"Error";
 return {nivel:"error",ruta,tipo:tipos.has(contexto.routeType)?contexto.routeType:"otro",
  metodo:metodos.has(solicitud.method)?solicitud.method:"otro",nombre};
}
export function registrarErrorServidor(error:unknown,solicitud:{path:string;method:string},contexto:{routerKind:string;routePath:string;routeType:string}):string{
 return "[sefting-error] "+JSON.stringify(eventoErrorServidor(error,solicitud,contexto));
}

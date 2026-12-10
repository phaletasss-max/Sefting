import assert from "node:assert/strict";
import {test} from "node:test";
import {eventoErrorServidor,registrarErrorServidor} from "../src/lib/sistema/registro-errores.ts";
import {destinoAlerta,notificarErrorServidor} from "../src/lib/sistema/alerta-errores.ts";
const req={path:"/sistema/clientes/87654321?q=40000001",method:"GET"};
const ctx={routerKind:"App Router",routePath:"/sistema/clientes/[id]",routeType:"render"};
test("registro omite mensaje, digest, path real y datos del cliente",()=>{
 const linea=registrarErrorServidor(Object.assign(new TypeError("cliente DNI 87654321 token secreto"),{digest:"privado"}),req,ctx);
 assert.deepEqual(JSON.parse(linea.slice(16)),{nivel:"error",ruta:"/sistema/clientes/[id]",tipo:"render",metodo:"GET",nombre:"TypeError"});
 for(const texto of ["87654321","40000001","secreto","privado","mensaje","camino"])assert.ok(!linea.includes(texto));
 assert.equal(eventoErrorServidor("secreto",req,{...ctx,routePath:"/sistema/12345678"}).ruta,"(ruta no disponible)");
});
test("aviso opt-in no transmite datos, no redirige y limita frecuencia",async()=>{
 const env={SEFTING_ALERTAS_ERRORES:"1",SEFTING_ALERTAS_URL:"https://avisos.example.com/webhook",VERCEL_ENV:"preview"};
 const evento=eventoErrorServidor(new Error("secreto"),req,ctx);
 assert.equal(destinoAlerta({...env,SEFTING_ALERTAS_ERRORES:"0"}),null);
 for(const url of ["http://avisos.example.com","https://127.0.0.1","https://a.internal","https://usuario@avisos.example.com"])assert.equal(destinoAlerta({...env,SEFTING_ALERTAS_URL:url}),null);
 let llamadas=0;
 const fake:typeof fetch=async(url,init)=>{
  llamadas++;assert.equal(url,env.SEFTING_ALERTAS_URL);assert.equal(init?.redirect,"error");
  assert.deepEqual(JSON.parse(String(init?.body)),{evento:"sefting-error",entorno:"preview",nivel:"error"});
  return new Response(null,{status:204});
 };
 assert.equal(await notificarErrorServidor(evento,{},fake,100000),"deshabilitado");
 assert.equal(await notificarErrorServidor(evento,env,fake,100000),"recibido");
 assert.equal(await notificarErrorServidor(evento,env,fake,100001),"limitado");
 assert.equal(llamadas,1);
 assert.equal(await notificarErrorServidor(evento,env,async()=>{throw Error("red")},160001),"fallido");
});

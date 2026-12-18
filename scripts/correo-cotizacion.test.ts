import assert from "node:assert/strict";
import {test} from "node:test";
import {prepararTaller} from "./taller-fixture.ts";
import {uuid} from "./kardex-fixture.ts";
import {configCorreo,enviarPdfCotizacion} from "../src/lib/sistema/correo-cotizacion.ts";
test("PT-26.3 reserva por versión, destinatario y rol; solo servicio confirma",async()=>{
 const {db,ids,como,uno,ingresar}=await prepararTaller();
 const q=uuid(0xbc01),id=uuid(0xbc02),prov=uuid(0xbc03),correo="cliente@example.test",sha="a".repeat(64);
 try{
  const visita=await ingresar();
  await como("vendedor");
  const cliente=await uno<string>("select cliente_id r from public.visitas where id=$1",[visita]);
  await db.query("select public.actualizar_contacto_cliente($1,null,$2,null,null,'{}')",[cliente,correo]);
  await db.query("select public.crear_cotizacion($1,$2,null,null,7,'','',$3::jsonb)",[q,visita,JSON.stringify([{producto_id:null,tipo:null,descripcion:"Servicio ficticio",unidad:"SERV",cantidad:"1",precio:"118",descuento:"0",afectacion:"gravado"}])]);
  await db.query("select public.enviar_cotizacion($1)",[q]);
  const revision=await uno<number>("select revision r from public.cotizaciones_erp where id=$1",[q]);
  const reservar=(actor:string,mail:string)=>uno<string>("select public.reservar_correo_cotizacion_servicio($1,$2,$3,$4,$5,$6) r",[id,q,actor,revision,mail,sha]);
  await assert.rejects(reservar(ids.admin,correo),/permission denied/);
  await db.exec("reset role; set role service_role");
  await assert.rejects(reservar(ids.vendedor,correo),/Acceso denegado/);
  await assert.rejects(reservar(ids.admin,"otro@example.test"),/Cambió el destinatario/);
  assert.equal(await reservar(ids.admin,correo),id);
  await assert.rejects(reservar(ids.admin,correo),/intento registrado/);
  await como("admin");
  assert.equal((await uno<{estado:string}>("select public.estado_correo_cotizacion_erp($1) r",[q]))?.estado,"reservado");
  await assert.rejects(db.query("select public.resolver_correo_cotizacion_servicio($1,$2)",[id,prov]),/permission denied/);
  await db.exec("reset role; set role service_role");
  assert.equal(await uno("select public.resolver_correo_cotizacion_servicio($1,$2) r",[id,prov]),true);
  assert.equal(await uno("select public.resolver_correo_cotizacion_servicio($1,null) r",[id]),false);
  await como("admin");
  assert.equal((await uno<{estado:string}>("select public.estado_correo_cotizacion_erp($1) r",[q]))?.estado,"aceptado");
  await como("mecanico");await assert.rejects(db.query("select public.estado_correo_cotizacion_erp($1)",[q]),/Acceso denegado/);
 }finally{await db.close();}
});
test("transporte aislado: deshabilitado por defecto, PDF, idempotencia y resultado incierto",async()=>{
 assert.equal(configCorreo({}),null);
 const config=configCorreo({SEFTING_CORREO_HABILITADO:"1",SEFTING_CORREO_FROM:"erp@example.test",SEFTING_CORREO_API_KEY:"re_ficticio123"});
 assert.ok(config);
 const id=uuid(0xbc11),proveedor=uuid(0xbc12);
 const datos={id,to:"cliente@example.test",codigo:"COT-000001",version:1,text:"Cotización adjunta",pdf:new TextEncoder().encode("%PDF-1.7 ficticio")};
 let llamadas=0;
 const fake:typeof fetch=async(url,init)=>{
  llamadas++;assert.equal(url,"https://api.resend.com/emails");
  assert.equal(new Headers(init?.headers).get("Idempotency-Key"),"sefting-cotizacion/"+id);
  const body=JSON.parse(String(init?.body));assert.deepEqual(body.to,[datos.to]);
  assert.equal(Buffer.from(body.attachments[0].content,"base64").toString(),"%PDF-1.7 ficticio");
  return Response.json({id:proveedor});
 };
 assert.equal(await enviarPdfCotizacion(config,datos,fake),proveedor);
 assert.equal(await enviarPdfCotizacion(config,{...datos,to:"a@x.test,b@x.test"},fake),null);
 assert.equal(llamadas,1);
 assert.equal(await enviarPdfCotizacion(config,datos,async()=>new Response("error",{status:500})),null);
 assert.equal(await enviarPdfCotizacion(config,datos,async()=>{throw Error("timeout");}),null);
});
test("modo simulado y copia de archivo: nunca llama al proveedor",async()=>{
 const base={SEFTING_CORREO_HABILITADO:"1",SEFTING_CORREO_FROM:"erp@example.test"};
 const sim=configCorreo({...base,SEFTING_CORREO_MODO:"simulado",SEFTING_CORREO_COPIA:"archivo@example.test"});
 assert.deepEqual(sim,{modo:"simulado",from:"erp@example.test",key:null,copia:"archivo@example.test"});
 assert.equal(configCorreo({...base,SEFTING_CORREO_MODO:"simulado",SEFTING_CORREO_COPIA:"no es correo"}),null);
 assert.equal(configCorreo(base),null,"modo real exige clave");
 const datos={id:uuid(0xbc21),to:"cliente@example.test",codigo:"COT-000002",version:1,text:"Cotización adjunta",pdf:new TextEncoder().encode("%PDF-1.7 ficticio")};
 let llamadas=0;
 const fake:typeof fetch=async(_url,init)=>{llamadas++;const body=JSON.parse(String(init?.body));assert.deepEqual(body.bcc,["archivo@example.test"]);return Response.json({id:uuid(0xbc22)});};
 assert.equal(await enviarPdfCotizacion(sim!,datos,fake),null);
 assert.equal(llamadas,0);
 const real=configCorreo({...base,SEFTING_CORREO_API_KEY:"re_ficticio123",SEFTING_CORREO_COPIA:"archivo@example.test"});
 assert.equal(await enviarPdfCotizacion(real!,datos,fake),uuid(0xbc22));
 assert.equal(llamadas,1);
});

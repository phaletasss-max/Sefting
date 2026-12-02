// Integration test: only disposable Supabase on localhost. No real client data.
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { importFixture } from "./erp-fixture.ts";
const url=process.env.ERP_TEST_SUPABASE_URL;
const anon=process.env.ERP_TEST_SUPABASE_ANON_KEY;
const serviceKey=process.env.ERP_TEST_SUPABASE_SERVICE_KEY;
if(!url||!anon||!serviceKey||process.env.ERP_TEST_CONFIRM!=="DISPOSABLE_LOCAL"||!["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname))
 throw new Error("Solo Supabase local desechable; se requiere ERP_TEST_CONFIRM=DISPOSABLE_LOCAL.");
const options={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(url,serviceKey,options);
const client=()=>createClient(url,anon,options);
const ok=(r,label)=>{assert.equal(r.error,null,label+": "+(r.error?.message??""));return r.data;};
const rpc=async(c,name,args)=>ok(await c.rpc(name,args),name);
function totp(secret){
 let bits=0,value=0;const bytes=[];
 for(const char of secret.toUpperCase().replace(/=+$/,"")){
  const digit="ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char);assert.ok(digit>=0);
  value=(value<<5)|digit;bits+=5;if(bits>=8){bytes.push((value>>>(bits-8))&255);bits-=8;}
 }
 const counter=Buffer.alloc(8);counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
 const digest=createHmac("sha1",Buffer.from(bytes)).update(counter).digest();
 const offset=digest[digest.length-1]&15;return String((digest.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,"0");
}
async function account(rol){
 const email=`sefting-${rol}-${randomUUID()}@example.test`,password="Synthetic-"+randomUUID()+"-Aa1!";
 const user=ok(await service.auth.admin.createUser({email,password,email_confirm:true}),"crear usuario local").user;
 ok(await service.from("perfiles").insert({id:user.id,nombre:"Usuario ficticio "+rol,rol,max_descuento:20,debe_cambiar_password:false}),"crear perfil");
 const c=client();ok(await c.auth.signInWithPassword({email,password}),"login "+rol);
 if(rol==="admin"){
  const factor=ok(await c.auth.mfa.enroll({factorType:"totp",friendlyName:"Prueba local"}),"enrolar TOTP");
  ok(await c.auth.mfa.challengeAndVerify({factorId:factor.id,code:totp(factor.totp.secret)}),"verificar TOTP");
  assert.equal(ok(await c.auth.mfa.getAuthenticatorAssuranceLevel(),"AAL").currentLevel,"aal2");
 }
 return {c,id:user.id};
}
async function rest(c,path,method="GET",body){
 const session=ok(await c.auth.getSession(),"sesión").session;
 const response=await fetch(url+"/rest/v1/"+path,{method,headers:{apikey:anon,Authorization:"Bearer "+session.access_token,"Content-Type":"application/json",Prefer:"return=representation"},...(body?{body:JSON.stringify(body)}:{})});
 const text=await response.text();let data;try{data=JSON.parse(text);}catch{data=text;}
 return {status:response.status,data};
}
const denied=r=>assert.ok([400,401,403,404,409,422].includes(r.status)||r.status===200&&Array.isArray(r.data)&&r.data.length===0,"Acceso inesperado: "+JSON.stringify(r));
const admin=await account("admin"),seller=await account("vendedor"),mechanic=await account("mecanico"),cashier=await account("caja"),other=await account("mecanico");
await rpc(service,"importar_catalogo_legacy",{datos:importFixture});
const catalog=await rpc(admin.c,"listar_catalogo_erp",{termino:"Filtro",clase:"producto",pagina:1});
const product=catalog[0];assert.ok(product?.id);assert.ok(!Object.hasOwn(product,"costo"));
const costs=await rest(admin.c,"producto_costos?select=id,costo&id=eq."+product.id);assert.equal(costs.status,200);assert.equal(Number(costs.data[0].costo),12);
for(const u of [seller,cashier,mechanic]){
 denied(await rest(u.c,"producto_costos?select=*"));
 denied(await rest(u.c,"productos?select=*"));
}
const sellerCatalog=await rest(seller.c,"rpc/detalle_catalogo_erp","POST",{producto:product.id});
assert.equal(sellerCatalog.status,200);assert.ok(sellerCatalog.data.length===1&&!Object.hasOwn(sellerCatalog.data[0],"costo"));
await rpc(admin.c,"guardar_configuracion_erp",{igv:18,descuento:10,vigencia:15,negativo:false});
const balances=await rpc(admin.c,"listar_saldos_erp",{termino:"Filtro"});const saldo=balances[0];
assert.ok(saldo?.id);
await rpc(admin.c,"ajustar_stock_erp",{existencia:saldo.id,delta:1,razon:"Ajuste de prueba"});
const after=await rpc(admin.c,"listar_saldos_erp",{termino:"Filtro"});
const movementCount=ok(await admin.c.from("movimientos_kardex").select("id"),"movimientos antes").length;
const reimport=await rpc(service,"importar_catalogo_legacy",{datos:{...importFixture,existencias:importFixture.existencias.map(e=>({...e,fisico:999}))}});
assert.equal(reimport.apertura_previamente_cerrada,true);assert.equal(reimport.diferencias.length,2);
assert.deepEqual(await rpc(admin.c,"listar_saldos_erp",{termino:"Filtro"}),after);
assert.equal(ok(await admin.c.from("movimientos_kardex").select("id"),"movimientos después").length,movementCount);
denied(await rest(seller.c,"existencias?select=*","PATCH",{fisico:999}));
console.log("PASS API: costos, catálogo y reimportación sin alterar stock");
async function quote(placa){
 const vehicle=await rpc(seller.c,"registrar_vehiculo",{p:{cliente_id:"",nombre:"Propietario ficticio",placa,marca:"Prueba",modelo:"Prueba",kilometraje:1}});
 const visit=await rpc(seller.c,"ingresar_visita",{p:{vehiculo_id:vehicle,kilometraje:2,combustible:"1/2"}});
 const doc=await rpc(seller.c,"guardar_cotizacion_erp",{p:{visita_id:visit,descripcion:"Servicio ficticio",items:[{producto_id:product.id,cantidad:1,descuento_pct:0}]}});
 return {visit,doc};
}
const first=await quote("TEST01"),second=await quote("TEST02");
const beforeSeries=ok(await admin.c.from("correlativos_internos").select("ultimo").eq("tipo","cotizacion").single(),"serie").ultimo;
await Promise.all([first,second].map(q=>rpc(seller.c,"estado_cotizacion_erp",{documento:q.doc,accion:"enviar"})));
const series=ok(await admin.c.from("correlativos_internos").select("ultimo").eq("tipo","cotizacion").single(),"serie").ultimo;
assert.equal(Number(series)-Number(beforeSeries),2);
const documents=ok(await seller.c.from("cotizaciones").select("id,correlativo").in("id",[first.doc,second.doc]),"cotizaciones");
assert.equal(new Set(documents.map(q=>q.correlativo)).size,2);
for(const q of [first,second])await rpc(seller.c,"estado_cotizacion_erp",{documento:q.doc,accion:"aprobar"});
denied(await rest(seller.c,"cotizaciones?id=eq."+first.doc,"PATCH",{descripcion:"Manipulación"}));
denied(await rest(seller.c,"rpc/guardar_cotizacion_erp","POST",{p:{id:first.doc,visita_id:first.visit,descripcion:"Manipulación",items:[{producto_id:product.id,cantidad:1,descuento_pct:0}]}}));
const args={documento:first.doc,mecanico:mechanic.id,instrucciones:"Trabajo ficticio",garantia:30};
const orders=await Promise.all([rpc(seller.c,"convertir_cotizacion_orden",args),rpc(admin.c,"convertir_cotizacion_orden",args)]);
assert.equal(orders[0],orders[1]);
const premature=await mechanic.c.rpc("iniciar_orden_erp",{documento:orders[0]});assert.match(premature.error?.message??"",/Cierra el acta de ingreso/);
const linked=ok(await admin.c.from("ordenes_trabajo").select("id").eq("cotizacion_id",first.doc),"orden única");assert.equal(linked.length,1);
for(const u of [mechanic,other]){
 denied(await rest(u.c,"cotizaciones?select=*"));
 denied(await rest(u.c,"cotizacion_items?select=*"));
 denied(await rest(u.c,"orden_trabajo_items?select=precio_unitario"));
 denied(await rest(u.c,"rpc/listar_catalogo_erp","POST",{termino:"Filtro",clase:"",pagina:1}));
}
const materials=await rest(mechanic.c,"materiales_orden?select=nombre,cantidad&orden_id=eq."+orders[0]);assert.equal(materials.status,200);assert.deepEqual(materials.data,[{nombre:"Filtro",cantidad:1}]);
denied(await rest(other.c,"materiales_orden?select=nombre,cantidad&orden_id=eq."+orders[0]));
console.log("PASS API: correlativos concurrentes, doble conversión, cotizaciones inmutables y aislamiento del mecánico");
const act=ok(await seller.c.from("actas").select("id").eq("visita_id",first.visit).eq("tipo","ingreso").single(),"acta");
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR6sAAAAASUVORK5CYII=","base64");
const bucket=ok(await service.storage.getBucket("actas-privadas"),"bucket");assert.equal(bucket.public,false);
for(const bad of [{p_mime:"text/html",p_bytes:100},{p_mime:"image/png",p_bytes:3145729}]){
 const invalid=await seller.c.rpc("reservar_evidencia_acta",{documento:act.id,p_clase:"foto",...bad});assert.match(invalid.error?.message??"",/Archivo inválido/);
}
const notWriter=await mechanic.c.rpc("reservar_evidencia_acta",{documento:act.id,p_clase:"foto",p_mime:"image/png",p_bytes:png.length});assert.match(notWriter.error?.message??"",/no autorizada/);
for(const kind of ["foto","firma"]){
 const object=await rpc(seller.c,"reservar_evidencia_acta",{documento:act.id,p_clase:kind,p_mime:"image/png",p_bytes:png.length});
 ok(await seller.c.storage.from("actas-privadas").upload(object,png,{contentType:"image/png",upsert:false}),"subir evidencia");
 await rpc(seller.c,"confirmar_evidencia_acta",{ruta:object,exito:true});
 const signed=ok(await seller.c.storage.from("actas-privadas").createSignedUrl(object,300),"URL firmada");assert.equal((await fetch(signed.signedUrl)).status,200);
 const own=ok(await mechanic.c.storage.from("actas-privadas").createSignedUrl(object,300),"evidencia asignada");assert.equal((await fetch(own.signedUrl)).status,200);
 assert.ok((await other.c.storage.from("actas-privadas").createSignedUrl(object,300)).error);
 assert.ok((await other.c.storage.from("actas-privadas").download(object)).error);
 assert.ok((await client().storage.from("actas-privadas").download(object)).error);
 if(kind==="foto"){
  const short=ok(await seller.c.storage.from("actas-privadas").createSignedUrl(object,1),"URL de prueba corta");
  await new Promise(resolve=>setTimeout(resolve,2200));assert.ok(!(await fetch(short.signedUrl)).ok,"URL vencida no debe servir evidencia");
 }
}
await rpc(seller.c,"guardar_acta_erp",{documento:act.id,p:{condicion:"Condición ficticia",firmante:"Firma ficticia",conformidad:true,checklist:{carroceria:"conforme",interior:"conforme",accesorios:"no_aplica",documentacion:"conforme"}}});
await rpc(seller.c,"cerrar_acta_erp",{documento:act.id});
await rpc(mechanic.c,"iniciar_orden_erp",{documento:orders[0]});
console.log("PASS API: orden creada antes de cerrar acta, inicio bloqueado hasta cierre");
const args2={documento:second.doc,mecanico:other.id,instrucciones:"Segunda orden ficticia",garantia:0};
const order2=await rpc(admin.c,"convertir_cotizacion_orden",args2);
await rpc(admin.c,"cancelar_orden_erp",{documento:order2,motivo:"Sin consumo, prueba de cancelación"});
const cancelled=ok(await admin.c.from("ordenes_trabajo").select("cancelada_en,motivo_cancelacion").eq("id",order2).single(),"orden cancelada");assert.ok(cancelled.cancelada_en);
console.log("PASS API: cancelación sin stock conserva la orden");
denied(await rest(seller.c,"rpc/guardar_acta_erp","POST",{documento:act.id,p:{condicion:"Cambio",firmante:"Otro",conformidad:true,checklist:{carroceria:"conforme",interior:"conforme",accesorios:"no_aplica",documentacion:"conforme"}}}));
const ownEvidence=await rest(mechanic.c,"acta_evidencias?select=id,acta_id");assert.equal(ownEvidence.status,200);assert.equal(ownEvidence.data.length,2);assert.ok(ownEvidence.data.every(e=>e.acta_id===act.id));
denied(await rest(other.c,"acta_evidencias?select=*"));
denied(await rest(other.c,"ordenes_trabajo?select=*&id=eq."+orders[0]));
assert.equal((await rest(mechanic.c,"ordenes_trabajo?select=id")).data.length,1);
denied(await rest(seller.c,"cotizacion_items?cotizacion_id=eq."+first.doc,"PATCH",{cantidad:99}));
denied(await rest(seller.c,"actas?id=eq."+act.id,"PATCH",{condicion:"Cambio directo"}));
console.log("PASS API: Storage privado, URL firmada, acta inmutable");

const {acceptance}=await import("./erp-acceptance-local.mjs");
await acceptance({admin,seller,cashier,mechanic,other,service,client,rpc,rest,ok,denied,product,png});

// Integration test: only disposable Supabase on localhost. No real client data.
import assert from "node:assert/strict";
import { createHmac, randomUUID, createHash } from "node:crypto";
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
const admin=await account("admin"),seller=await account("vendedor"),mechanic=await account("mecanico"),cashier=await account("caja");
const a=admin.c;
const explicit=(r,pattern)=>{assert.ok([400,401,403,404,409,422].includes(r.status),JSON.stringify(r));if(pattern)assert.match(r.data?.message??"",pattern);};
// Synthetic checksummed identifiers used only in local CI, never sent externally.
await rpc(service,"importar_catalogo_legacy",{datos:{...importFixture,empresa:{...importFixture.empresa,ruc:"20000000001"}}});
const product=(await rpc(a,"listar_catalogo_erp",{termino:"Filtro",clase:"producto",pagina:1}))[0];
async function order(plate,qty=2,inc=false,discount=0){
 await rpc(a,"guardar_configuracion_erp",{igv:18,descuento:20,vigencia:15,negativo:false,incluye_igv:inc,exigir_acta:false});
 const vehicle=await rpc(seller.c,"registrar_vehiculo",{p:{cliente_id:"",nombre:"Receptor ficticio",placa:plate,marca:"Demo",modelo:"Demo",kilometraje:0}});
 const visit=await rpc(seller.c,"ingresar_visita",{p:{vehiculo_id:vehicle,kilometraje:1,combustible:"1/2"}});
 const quote=await rpc(seller.c,"guardar_cotizacion_erp",{p:{visita_id:visit,descripcion:"Prueba CPE",items:[{producto_id:product.id,cantidad:qty,descuento_pct:discount}]}});
 await rpc(seller.c,"estado_cotizacion_erp",{documento:quote,accion:"enviar"});
 await rpc(seller.c,"estado_cotizacion_erp",{documento:quote,accion:"aprobar"});
 return await rpc(seller.c,"convertir_cotizacion_orden",{documento:quote,mecanico:mechanic.id,instrucciones:"Prueba CPE",garantia:0});
}
const o=await order("CPE001",2,false,10);
const args={p_solicitud:randomUUID(),p_orden:o,p_tipo:"01",p_doc_tipo:"6",p_documento:"10000000006",p_nombre:"Receptor ficticio",p_forma:"contado",p_pendiente:0,p_vencimiento:null};
const before=await rpc(a,"listar_saldos_erp",{termino:"Filtro"});
explicit(await rest(seller.c,"rpc/preparar_cpe_erp","POST",{...args,p_doc_tipo:"1",p_documento:"12345678"}),/Documento receptor/);
explicit(await rest(seller.c,"rpc/preparar_cpe_erp","POST",{...args,p_documento:"10000000000"}),/Documento receptor/);
explicit(await rest(mechanic.c,"rpc/preparar_cpe_erp","POST",args),/no autorizada/);
const [id,id2]=await Promise.all([rpc(seller.c,"preparar_cpe_erp",args),rpc(cashier.c,"preparar_cpe_erp",args)]);assert.equal(id,id2);
const d=ok(await a.from("preparaciones_cpe").select("*").eq("id",id).single(),"preparación");
assert.deepEqual([d.estado,Number(d.subtotal),Number(d.igv),Number(d.total)],["preparado",90,16.2,106.2]);
const lines=ok(await a.from("preparacion_cpe_items").select("*").eq("preparacion_id",id),"líneas");
assert.equal(lines.length,1);assert.deepEqual([Number(lines[0].descuento),Number(lines[0].total)],[10,106.2]);
explicit(await rest(a,"rpc/preparar_cpe_erp","POST",{...args,p_nombre:"Otro receptor"}),/Solicitud reutilizada/);
explicit(await rest(a,"rpc/preparar_cpe_erp","POST",{...args,p_solicitud:randomUUID()}),/preparación activa/);
explicit(await rest(a,"preparaciones_cpe?id=eq."+id,"PATCH",{total:1}));
explicit(await rest(a,"preparacion_cpe_items?preparacion_id=eq."+id,"PATCH",{cantidad:9}));
denied(await rest(mechanic.c,"preparaciones_cpe?select=*"));denied(await rest(mechanic.c,"preparacion_cpe_items?select=*"));
explicit(await rest(seller.c,"rpc/descartar_preparacion_cpe_erp","POST",{p_id:id,p_motivo:"No autorizado"}),/Autorización/);
await rpc(a,"descartar_preparacion_cpe_erp",{p_id:id,p_motivo:"Corrección de prueba"});
assert.equal(ok(await a.from("preparaciones_cpe").select("estado").eq("id",id).single(),"descarte").estado,"descartado");
assert.equal(ok(await a.from("preparacion_cpe_items").select("id").eq("preparacion_id",id),"histórico").length,1);
const b=await rpc(a,"preparar_cpe_erp",{...args,p_solicitud:randomUUID(),p_tipo:"03",p_doc_tipo:"1",p_documento:"12345678"});
assert.notEqual(id,b);
const credit=await order("CPE002",1,true);
const baseCredit={...args,p_solicitud:randomUUID(),p_orden:credit,p_forma:"credito",p_pendiente:50,p_vencimiento:"2099-01-01"};
explicit(await rest(a,"rpc/preparar_cpe_erp","POST",{...baseCredit,p_vencimiento:null}),/Forma de pago/);
explicit(await rest(a,"rpc/preparar_cpe_erp","POST",{...baseCredit,p_pendiente:51}),/Forma de pago/);
const cid=await rpc(a,"preparar_cpe_erp",baseCredit);
const c=ok(await a.from("preparaciones_cpe").select("*").eq("id",cid).single(),"crédito");
assert.deepEqual([Number(c.subtotal),Number(c.igv),Number(c.total),Number(c.saldo_pendiente)],[42.37,7.63,50,50]);
assert.deepEqual(await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),before);
const cancel=await order("CPE003",1);
await rpc(a,"cancelar_orden_erp",{documento:cancel,motivo:"Prueba de orden cancelada"});
explicit(await rest(a,"rpc/preparar_cpe_erp","POST",{...args,p_solicitud:randomUUID(),p_orden:cancel}),/Orden cancelada/);
console.log("PASS F5 API: preparación fiscal 01/03, crédito, importes, concurrencia, inmutabilidad, roles y no afectación de inventario");

const demoOrder=await order("CPE004",1,false,0);
const demoPrep=await rpc(a,"preparar_cpe_erp",{...args,p_solicitud:randomUUID(),p_orden:demoOrder});
const reserve={p_preparacion:demoPrep,p_serie:"F001",p_ruc:"20000000001"};
explicit(await rest(seller.c,"rpc/reservar_emision_demo_erp","POST",reserve),/no autorizada/);
explicit(await rest(a,"rpc/reservar_emision_demo_erp","POST",{...reserve,p_ruc:"10000000006"}),/Emisor o serie/);
const [first,second]=await Promise.all([rpc(a,"reservar_emision_demo_erp",reserve),rpc(a,"reservar_emision_demo_erp",reserve)]);
assert.equal(first.id,second.id);assert.equal(Number(first.nueva)+Number(second.nueva),1);
assert.equal(first.payload.numero,1);assert.equal(first.payload.serie,"F001");assert.equal(first.payload.total,59);
assert.deepEqual(first.payload.items.map(x=>[x.unidad_de_medida,x.valor_unitario,x.precio_unitario,x.subtotal,x.igv,x.total]),[["NIU",50,59,50,9,59]]);
const response={tipo_de_comprobante:1,serie:"F001",numero:1,aceptada_por_sunat:true,sunat_responsecode:"0"};
const record={p_emision:first.id,p_operacion:"consultar_comprobante",p_http:200,p_respuesta:response};
explicit(await rest(a,"rpc/registrar_respuesta_cpe_demo_erp","POST",record));
assert.equal(await rpc(service,"registrar_respuesta_cpe_demo_erp",{...record,p_respuesta:{...response,numero:999}}),"pendiente_consulta");
assert.equal(await rpc(service,"registrar_respuesta_cpe_demo_erp",{...record,p_http:0,p_respuesta:{error:"timeout simulado"}}),"pendiente_consulta");
assert.equal(await rpc(service,"registrar_respuesta_cpe_demo_erp",record),"aceptado_demo");
assert.equal((await rpc(a,"reservar_emision_demo_erp",reserve)).nueva,false);
denied(await rest(mechanic.c,"emisiones_cpe_demo?select=*"));
denied(await rest(seller.c,"respuestas_cpe_demo?select=*"));
const boletaOrder=await order("CPE005",1,false,0);
const boletaPrep=await rpc(a,"preparar_cpe_erp",{...args,p_solicitud:randomUUID(),p_orden:boletaOrder,p_tipo:"03",p_doc_tipo:"1",p_documento:"12345678"});
const boletaDemo=await rpc(a,"reservar_emision_demo_erp",{p_preparacion:boletaPrep,p_serie:"B001",p_ruc:"20000000001"});
assert.deepEqual([boletaDemo.payload.tipo_de_comprobante,boletaDemo.payload.serie,boletaDemo.payload.numero],[2,"B001",1]);
explicit(await rest(a,"rpc/reservar_emision_demo_erp","POST",{p_preparacion:b,p_serie:"B001",p_ruc:"20000000001"}),/descuento requiere homologación/);
explicit(await rest(a,"rpc/reservar_emision_demo_erp","POST",{p_preparacion:cid,p_serie:"F001",p_ruc:"20000000001"}),/limitada a contado/);
console.log("PASS F5 DEMO local: correlativos concurrentes, payload, identidad de respuesta, permisos, consulta sin reenvío. Proveedor simulado, sin red externa.");

explicit(await rest(a,"rpc/descartar_preparacion_cpe_erp","POST",{p_id:demoPrep,p_motivo:"No descartar emisión"}),/emisión reservada/);
const contents={pdf:{bytes:Buffer.from("%PDF-1.4\nfixture"),mime:"application/pdf",ext:"pdf"},xml:{bytes:Buffer.from("<?xml version='1.0'?><Invoice/>"),mime:"application/xml",ext:"xml"},cdr:{bytes:Buffer.from([80,75,3,4,0,0,0,0]),mime:"application/zip",ext:"zip"}};
for(const [kind,f] of Object.entries(contents)){
 const sha=createHash("sha256").update(f.bytes).digest("hex");
 const name=first.id+"/"+kind+"-"+sha+"."+f.ext;
 const params={p_emision:first.id,p_clase:kind,p_sha256:sha,p_bytes:f.bytes.length};
 explicit(await rest(a,"rpc/registrar_archivo_cpe_demo_erp","POST",params));
 ok(await service.storage.from("cpe-demo-privado").upload(name,f.bytes,{contentType:f.mime,upsert:false}),"subir archivo sintético");
 const registered=await rpc(service,"registrar_archivo_cpe_demo_erp",params);
 assert.equal(await rpc(service,"registrar_archivo_cpe_demo_erp",params),registered);
 const signed=ok(await a.storage.from("cpe-demo-privado").createSignedUrl(name,60),"URL admin");
 assert.ok(signed.signedUrl);assert.ok((await mechanic.c.storage.from("cpe-demo-privado").createSignedUrl(name,60)).error);
 assert.ok((await seller.c.storage.from("cpe-demo-privado").download(name)).error);
 assert.ok((await a.storage.from("cpe-demo-privado").upload(name,f.bytes,{upsert:true,contentType:f.mime})).error);
}
assert.equal(ok(await a.from("archivos_cpe_demo").select("id").eq("emision_id",first.id),"archivos").length,3);
denied(await rest(seller.c,"archivos_cpe_demo?select=*"));
console.log("PASS F5 DEMO local: archivo privado, metadatos idempotentes, acceso admin, no sobrescritura y descarte bloqueado");

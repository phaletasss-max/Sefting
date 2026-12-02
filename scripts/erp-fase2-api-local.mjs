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
const admin=await account("admin"),seller=await account("vendedor"),mechanic=await account("mecanico"),cashier=await account("caja");
await rpc(service,"importar_catalogo_legacy",{datos:importFixture});
const a=admin.c;
const initial=await rpc(a,"listar_saldos_erp",{termino:"Filtro"});
const from=initial.find(x=>x.almacen==="almacen1");assert.ok(from);
const warehouses=ok(await a.from("almacenes").select("id,legacy_id"),"almacenes");
const destination=warehouses.find(x=>x.legacy_id==="almacen2").id;
const key=randomUUID();
const args={p_solicitud:key,p_tipo:"transferencia",p_origen:from.id,p_destino:destination,p_cantidad:1,p_motivo:"Transferencia API fase 2"};
const explicit=(r,pattern)=>{assert.ok([400,401,403,404,409,422].includes(r.status),JSON.stringify(r));if(pattern)assert.match(r.data?.message??"",pattern);};
const documents=await Promise.all([rpc(a,"registrar_documento_stock",args),rpc(a,"registrar_documento_stock",args)]);
assert.equal(documents[0],documents[1]);
const doc=documents[0];
const rows=async id=>ok(await a.from("movimientos_kardex").select("cantidad,documento_stock_id").eq("documento_stock_id",id).order("cantidad"),"kardex");
assert.deepEqual((await rows(doc)).map(x=>Number(x.cantidad)),[-1,1]);
assert.equal(ok(await a.from("documentos_stock").select("id").eq("solicitud",key),"documento").length,1);
const after=await rpc(a,"listar_saldos_erp",{termino:"Filtro"});
assert.deepEqual(after.map(x=>Number(x.saldo)),[1,4]);
explicit(await rest(a,"rpc/registrar_documento_stock","POST",{...args,p_cantidad:2}),/Solicitud reutilizada/);
const freshWarehouse=await rpc(a,"guardar_almacen_erp",{p_id:null,p_nombre:"Almacén API nuevo",p_activo:true});
explicit(await rest(a,"rpc/registrar_documento_stock","POST",{...args,p_solicitud:randomUUID(),p_destino:freshWarehouse,p_cantidad:100}),/Stock negativo/);
assert.deepEqual(await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),after);
const revArgs={p_documento:doc,p_solicitud:randomUUID(),p_motivo:"Reversión API"};
const rev=await Promise.all([rpc(a,"revertir_documento_stock",revArgs),rpc(a,"revertir_documento_stock",revArgs)]);
assert.equal(rev[0],rev[1]);assert.deepEqual((await rows(rev[0])).map(x=>Number(x.cantidad)),[-1,1]);
explicit(await rest(a,"rpc/revertir_documento_stock","POST",{...revArgs,p_solicitud:randomUUID()}),/ya revertido/);
assert.deepEqual(await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),initial);
for(const u of [seller,mechanic,cashier]){
 explicit(await rest(u.c,"rpc/registrar_documento_stock","POST",{...args,p_solicitud:randomUUID()}),/no autorizada/);
 const d=await rest(u.c,"documentos_stock?select=*");denied(d);
 const k=await rest(u.c,"rpc/consultar_kardex_erp","POST",{});assert.equal(k.status,200);assert.deepEqual(k.data,[]);
}
explicit(await rest(a,"documentos_stock?id=eq."+doc,"PATCH",{motivo:"Alterado"}));
explicit(await rest(a,"movimientos_kardex?documento_stock_id=eq."+doc,"PATCH",{cantidad:99}));
console.log("PASS F2 API: transferencia y reversión concurrentes, atomicidad, permisos e inmutabilidad");

const originWarehouse=warehouses.find(x=>x.legacy_id==="almacen1").id;
const product=ok(await a.rpc("listar_catalogo_erp",{termino:"Filtro",clase:"producto",pagina:1}),"producto")[0];
await rpc(a,"configurar_consumo_orden_erp",{p_activo:true,p_almacen:originWarehouse});
await rpc(a,"guardar_configuracion_erp",{igv:18,descuento:0,vigencia:15,negativo:false,incluye_igv:false,exigir_acta:false});
async function order(plate,qty){
 const vehicle=await rpc(seller.c,"registrar_vehiculo",{p:{cliente_id:"",nombre:"Prueba consumo",placa:plate,marca:"Demo",modelo:"Demo",kilometraje:0}});
 const visit=await rpc(seller.c,"ingresar_visita",{p:{vehiculo_id:vehicle,kilometraje:1,combustible:"1/2"}});
 const quote=await rpc(seller.c,"guardar_cotizacion_erp",{p:{visita_id:visit,descripcion:"Consumo prueba",items:[{producto_id:product.id,cantidad:qty,descuento_pct:0},{producto_id:product.id,cantidad:qty,descuento_pct:0}]}});
 await rpc(seller.c,"estado_cotizacion_erp",{documento:quote,accion:"enviar"});
 await rpc(seller.c,"estado_cotizacion_erp",{documento:quote,accion:"aprobar"});
 const id=await rpc(seller.c,"convertir_cotizacion_orden",{documento:quote,mecanico:mechanic.id,instrucciones:"Consumo prueba",garantia:0});
 return {id,visit};
}
const excessive=await order("F2TEST01",2);
explicit(await rest(mechanic.c,"rpc/iniciar_orden_erp","POST",{documento:excessive.id}),/Stock insuficiente/);
assert.equal(ok(await a.from("visitas").select("estado").eq("id",excessive.visit).single(),"visita").estado,"asignado");
assert.deepEqual(await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),initial);
const good=await order("F2TEST02",1);
await Promise.all([rpc(mechanic.c,"iniciar_orden_erp",{documento:good.id}),rpc(mechanic.c,"iniciar_orden_erp",{documento:good.id})]);
const used=ok(await a.from("movimientos_kardex").select("cantidad,tipo,valor_movimiento").eq("orden_id",good.id),"consumo");
assert.equal(used.length,1);assert.equal(Number(used[0].cantidad),-2);assert.equal(Number(used[0].valor_movimiento),-24);
assert.equal(ok(await a.from("visitas").select("estado").eq("id",good.visit).single(),"visita").estado,"en_proceso");
explicit(await rest(a,"rpc/cancelar_orden_erp","POST",{documento:good.id,motivo:"Cancelación ordinaria"}),/movimientos de stock/);
explicit(await rest(mechanic.c,"rpc/revertir_y_cancelar_orden_erp","POST",{p_orden:good.id,p_motivo:"No autorizado"}),/no autorizada/);
const reverseOrder={p_orden:good.id,p_motivo:"Devolución y cancelación explícita"};
const cancelled=await Promise.all([rpc(a,"revertir_y_cancelar_orden_erp",reverseOrder),rpc(a,"revertir_y_cancelar_orden_erp",reverseOrder)]);
assert.equal(cancelled[0],cancelled[1]);assert.deepEqual(await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),initial);
assert.equal(ok(await a.from("visitas").select("estado").eq("id",good.visit).single(),"visita").estado,"cancelado");
assert.equal(ok(await a.from("movimientos_kardex").select("id").eq("orden_id",good.id),"kardex consumo").length,2);
console.log("PASS F2 API: consumo agrupado, stock insuficiente sin avance, inicio concurrente y reversión explícita");

const value=async()=>await rpc(a,"consultar_valorizacion_erp",{p_termino:"Filtro"});
const valuePair=async()=>(await value()).map(x=>[Number(x.valor),Number(x.costo_promedio)]);
assert.deepEqual(await valuePair(),[[24,12],[36,12]]);
const purchase={p_solicitud:randomUUID(),p_tipo:"entrada",p_origen:from.id,p_destino:null,p_cantidad:2,p_motivo:"Entrada valorizada prueba",p_costo:20};
explicit(await rest(a,"rpc/registrar_documento_stock","POST",{...purchase,p_costo:null}),/Costo de entrada/);
const pid=await rpc(a,"registrar_documento_stock",purchase);
assert.equal(await rpc(a,"registrar_documento_stock",purchase),pid);
explicit(await rest(a,"rpc/registrar_documento_stock","POST",{...purchase,p_costo:21}),/costo distinto/);
assert.deepEqual(await valuePair(),[[64,16],[36,12]]);
const transfer=await rpc(a,"registrar_documento_stock",{...args,p_solicitud:randomUUID()});
assert.deepEqual(await valuePair(),[[48,16],[52,13]]);
const costTrail=ok(await a.from("movimientos_kardex").select("valor_movimiento").eq("documento_stock_id",transfer).order("cantidad"),"valor de transferencia");
assert.deepEqual(costTrail.map(x=>Number(x.valor_movimiento)),[-16,16]);
await rpc(a,"revertir_documento_stock",{p_documento:transfer,p_solicitud:randomUUID(),p_motivo:"Reversión valorizada"});
assert.deepEqual(await valuePair(),[[64,16],[36,12]]);
const reconcile={p_existencia:from.id,p_costo:17,p_motivo:"Conciliación con fuente ficticia"};
await rpc(a,"conciliar_valor_stock_erp",reconcile);
assert.deepEqual(await valuePair(),[[68,17],[36,12]]);
explicit(await rest(a,"rpc/conciliar_valor_stock_erp","POST",reconcile),/Costo operativo/);
for(const u of [seller,mechanic,cashier]){
 denied(await rest(u.c,"valor_existencias?select=*"));
 denied(await rest(u.c,"conciliaciones_valor_stock?select=*"));
 const v=await rest(u.c,"rpc/consultar_valorizacion_erp","POST",{});assert.equal(v.status,200);assert.deepEqual(v.data,[]);
 explicit(await rest(u.c,"rpc/conciliar_valor_stock_erp","POST",reconcile),/no autorizada/);
}
console.log("PASS F2 API: costo de entrada, promedio, transferencia valorizada, conciliación e aislamiento de costos");

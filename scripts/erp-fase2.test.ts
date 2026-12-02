import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {createAuthFixture} from "./sistema-auth-fixture.ts";
import {importFixture} from "./erp-fixture.ts";
const admin="00000000-0000-4000-8000-000000000071",seller="00000000-0000-4000-8000-000000000072";
const migration="20261202060000_erp_movimientos_stock.sql";
async function setup(){
 const db=await PGlite.create();
 await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
 await createAuthFixture(db);
 for(const f of (await readdir("supabase/migrations")).filter(f=>f.endsWith(".sql")&&f<"20261202060000").sort())await db.exec(await readFile("supabase/migrations/"+f,"utf8"));
 for(const [id,rol] of [[admin,"admin"],[seller,"vendedor"]]){
  await db.query("insert into auth.users(id) values($1)",[id]);
  await db.query("insert into public.perfiles(id,nombre,rol,debe_cambiar_password,max_descuento) values($1,'Prueba',$2,false,0)",[id,rol]);
 }
 await db.exec("set role service_role");
 await db.query("select public.importar_catalogo_legacy($1::jsonb)",[JSON.stringify(importFixture)]);
 await db.exec("reset role");
 return db;
}
async function role(db:PGlite,id=admin){
 await db.exec("reset role; set role authenticated");
 await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[id,JSON.stringify({aal:id===admin?"aal2":"aal1"})]);
}
async function ids(db:PGlite){
 return (await db.query<{origin:string;dest:string}>("select e.id as origin,a.id as dest from public.existencias e cross join public.almacenes a where e.legacy_id='e1' and a.legacy_id='almacen2'")).rows[0];
}
async function balances(db:PGlite){
 return (await db.query<{fisico:string}>("select fisico::text from public.existencias order by legacy_id")).rows.map(x=>Number(x.fisico));
}
async function movement(db:PGlite,key:string,tipo:string,origin:string,dest:string|null,qty:number){
 return (await db.query<{id:string}>("select public.registrar_documento_stock($1,$2,$3,$4,$5,'Prueba fase 2') id",[key,tipo,origin,dest,qty])).rows[0].id;
}
test("F2-01 migración y rollback conservan apertura",async()=>{
 const db=await setup();
 try{
 const before=await balances(db);
 await db.exec(await readFile("supabase/migrations/"+migration,"utf8"));
 assert.deepEqual(await balances(db),before);
 await db.exec(await readFile("supabase/rollback/"+migration,"utf8"));
 assert.deepEqual(await balances(db),before);
 }finally{await db.close();}
});
test("F2-02 transferencias atómicas, idempotencia, reversión y permisos",async()=>{
 const db=await setup();
 try{
 await db.exec(await readFile("supabase/migrations/"+migration,"utf8"));
 const {origin,dest}=await ids(db);
 await role(db);
 const key=randomUUID();
 const id=await movement(db,key,"transferencia",origin,dest,1);
 assert.equal(await movement(db,key,"transferencia",origin,dest,1),id);
 await assert.rejects(movement(db,key,"transferencia",origin,dest,2),/Solicitud reutilizada/);
 assert.equal((await db.query<{n:number}>("select count(*)::int n from public.movimientos_kardex where documento_stock_id=$1",[id])).rows[0].n,2);
 const pair=(await db.query<{cantidad:string}>("select cantidad::text from public.movimientos_kardex where documento_stock_id=$1 order by cantidad",[id])).rows.map(x=>Number(x.cantidad));assert.deepEqual(pair,[-1,1]);
 await assert.rejects(movement(db,randomUUID(),"transferencia",origin,dest,100),/Stock negativo/);
 await assert.rejects(db.query("update public.movimientos_kardex set cantidad=9 where documento_stock_id=$1",[id]),/permission denied/);
 await db.exec("reset role");assert.deepEqual(await balances(db),[1,4]);await role(db);
 const revKey=randomUUID();const reverse=async(k:string)=>(await db.query<{id:string}>("select public.revertir_documento_stock($1,$2,'Reversión prueba') id",[id,k])).rows[0].id;
 const rev=await reverse(revKey);assert.equal(await reverse(revKey),rev);
 await assert.rejects(reverse(randomUUID()),/ya revertido/);
 await db.exec("reset role");assert.deepEqual(await balances(db),[2,3]);await role(db);
 await movement(db,randomUUID(),"entrada",origin,null,2);await movement(db,randomUUID(),"salida",origin,null,1);
 await db.exec("reset role");assert.deepEqual(await balances(db),[3,3]);await role(db,seller);
 await assert.rejects(movement(db,randomUUID(),"entrada",origin,null,1),/no autorizada/);
 assert.deepEqual((await db.query("select * from public.documentos_stock")).rows,[]);
 assert.deepEqual((await db.query("select * from public.consultar_kardex_erp()")).rows,[]);
 await db.exec("reset role");
 await assert.rejects(db.exec(await readFile("supabase/rollback/"+migration,"utf8")),/Hay operaciones de fase 2/);
 await db.exec("rollback");
 assert.deepEqual(await balances(db),[3,3]);
 }finally{await db.close();}
});
test("F2-03 almacenes: alta, edición, inactivación y destino nuevo",async()=>{
 const db=await setup();try{
 await db.exec(await readFile("supabase/migrations/"+migration,"utf8"));const {origin}=await ids(db);await role(db);
 const warehouse=(await db.query<{id:string}>("select public.guardar_almacen_erp(null,'Prueba nuevo',true) id")).rows[0].id;
 await assert.rejects(db.query("select public.guardar_almacen_erp(null,'prueba nuevo',true)"),/duplicado/);
 await db.query("select public.guardar_almacen_erp($1,'Prueba renombrado',true)",[warehouse]);
 const id=await movement(db,randomUUID(),"transferencia",origin,warehouse,1);
 assert.equal((await db.query<{n:number}>("select count(*)::int n from public.movimientos_kardex where documento_stock_id=$1",[id])).rows[0].n,2);
 await assert.rejects(db.query("select public.guardar_almacen_erp($1,'Prueba renombrado',false)",[warehouse]),/con saldo/);
 await db.query("select public.revertir_documento_stock($1,$2,'Devolver material')",[id,randomUUID()]);
 await db.query("select public.guardar_almacen_erp($1,'Prueba renombrado',false)",[warehouse]);
 await assert.rejects(movement(db,randomUUID(),"transferencia",origin,warehouse,1),/destino inválido/);
 }finally{await db.close();}
});

test("F2-04 valorización: promedio ponderado y transferencia sin crear valor",async()=>{
 const db=await setup();try{
 await db.exec(await readFile("supabase/migrations/"+migration,"utf8"));
 await db.exec(await readFile("supabase/migrations/20261202060001_erp_valorizacion.sql","utf8"));
 const {origin,dest}=await ids(db);await role(db);
 const val=async()=>(await db.query<{valor:string,costo_promedio:string}>("select valor::text,costo_promedio::text from public.consultar_valorizacion_erp() order by almacen")).rows.map(x=>[Number(x.valor),Number(x.costo_promedio)]);
 assert.deepEqual(await val(),[[24,12],[36,12]]);
 await assert.rejects(movement(db,randomUUID(),"entrada",origin,null,2),/Costo de entrada/);
 await db.query("select public.registrar_documento_stock($1,'entrada',$2,null,2,'Compra ficticia',20)",[randomUUID(),origin]);
 assert.deepEqual(await val(),[[64,16],[36,12]]);
 const doc=await movement(db,randomUUID(),"transferencia",origin,dest,1);
 assert.deepEqual(await val(),[[48,16],[52,13]]);
 const k=(await db.query<{valor:string}>("select valor_movimiento::text valor from public.movimientos_kardex where documento_stock_id=$1 order by cantidad",[doc])).rows.map(x=>Number(x.valor));
 assert.deepEqual(k,[-16,16]);
 await db.query("select public.revertir_documento_stock($1,$2,'Reversión valorizada')",[doc,randomUUID()]);
 assert.deepEqual(await val(),[[64,16],[36,12]]);
 await db.query("select public.conciliar_valor_stock_erp($1,17,'Costo confirmado por conteo')",[origin]);
 assert.deepEqual(await val(),[[68,17],[36,12]]);
 await assert.rejects(db.query("select public.conciliar_valor_stock_erp($1,18,'Segundo ajuste')",[origin]),/Costo operativo/);
 await role(db,seller);assert.deepEqual((await db.query("select * from public.valor_existencias")).rows,[]);
 assert.deepEqual((await db.query("select * from public.consultar_valorizacion_erp()")).rows,[]);
 assert.deepEqual((await db.query("select * from public.conciliaciones_valor_stock")).rows,[]);
 await assert.rejects(db.query("select public.conciliar_valor_stock_erp($1,10,'No autorizado')",[origin]),/no autorizada/);
 }finally{await db.close();}
});

import assert from "node:assert/strict";
import {test} from "node:test";
import {createHash,randomBytes} from "node:crypto";
import {prepararTaller} from "./taller-fixture.ts";
import {uuid} from "./kardex-fixture.ts";
const hash=()=>createHash("sha256").update(randomBytes(32)).digest("hex");
test("PT-24.2: enlaces aislados, revocables, expiración, respuesta única y límite de intentos",async()=>{
 const {db,ids,como,uno,ingresar,orden,avanzar}=await prepararTaller();
 const linea={producto_id:null,tipo:null,descripcion:"Servicio ficticio",unidad:"SERV",cantidad:"1",precio:"118.00",descuento:"0",afectacion:"gravado"};
 const server=async()=>{await db.exec("reset role; select set_config('request.jwt.claim.sub','',false); set role service_role");};
 const leer=(h:string,ip="192.0.2.1")=>uno<unknown>("select public.ver_cotizacion_publica($1,$2::inet) r",[h,ip]);
 try{
  await db.exec("update privado.control_adicionales_ot set habilitado=true");
  const preparar=async(n:number)=>{
   const visita=await ingresar(),ot=await orden(visita),q=uuid(n),a=uuid(n+1);
   await como("vendedor");
   await db.query("select public.crear_cotizacion($1,$2,null,null,7,'','',$3::jsonb)",[q,visita,JSON.stringify([linea])]);
   await db.query("select public.enviar_cotizacion($1)",[q]);await db.query("select public.aprobar_cotizacion($1,'Cliente ficticio','firma')",[q]);
   await avanzar(visita,"en_proceso",{operador_id:ids.mecanico,instrucciones:"Diagnóstico",garantia_dias:30});
   await db.query("select public.guardar_adicional_ot_erp($1,$2,7,'','',$3::jsonb)",[a,ot,JSON.stringify([{...linea,descripcion:"Adicional "+n},{...linea,precio:"59.00"}])]);
   await como("admin");await db.query("select public.enviar_adicional_ot_erp($1,$2,'Revisión comercial')",[a,ot]);
   return {a,ot};
  };
  const a=await preparar(0xc001),b=await preparar(0xc011);
  const emitir=(x:typeof a,h:string)=>uno<string>("select public.emitir_enlace_adicional_erp($1,$2,$3,24) r",[x.a,x.ot,h]);
  const h1=hash(),h2=hash(),h3=hash(),h4=hash();
  await emitir(a,h1);await emitir(a,h2);await emitir(b,h3);
  await assert.rejects(leer(h2),/permission denied/);
  await server();
  assert.equal(await leer(h1),null);
  const d=await leer(h2);assert.match(JSON.stringify(d),/Adicional 49153/);
  assert.doesNotMatch(JSON.stringify(d),/Adicional 49169|producto_id|costo|principal|orden_id|huella/);
  assert.match(JSON.stringify(await leer(h3)),/Adicional 49169/);
  await como("admin");await db.query("select public.revocar_enlace_adicional_erp($1,$2)",[b.a,b.ot]);await emitir(b,h4);
  await db.exec("reset role; update privado.enlaces_cliente set emitido=now()-interval '2 days',vence=now()-interval '1 day' where huella='"+h4+"'");
  await server();assert.equal(await leer(h3),null);assert.equal(await leer(h4),null);
  const responder=(h:string,ls:number[])=>uno<boolean>("select public.responder_cotizacion_publica($1,'192.0.2.2'::inet,'Prueba',true,$2::int[],'Cliente ficticio') r",[h,ls]);
  assert.equal(await responder(h2,[999]),false);
  assert.equal(await responder(h2,[2]),true);assert.equal(await responder(h2,[2]),false);assert.equal(await leer(h2),null);
  for(let i=0;i<20;i++)assert.equal(await leer(hash(),"192.0.2.3"),null);
  assert.equal(await responder(h3,[1]),false);
  await db.exec("reset role");
  const r=await uno<{estado:string;resuelta_por:string|null;aprobadas:number[]}>("select jsonb_build_object('estado',estado,'resuelta_por',resuelta_por,'aprobadas',aprobadas) r from privado.borradores_adicionales_ot where id=$1",[a.a]);
  assert.deepEqual(r,{estado:"aprobada",resuelta_por:null,aprobadas:[2]});
  assert.equal(await uno("select estado r from public.ordenes_trabajo where id=$1",[a.ot]),"en_reparacion");
  assert.equal(await uno("select count(*)::int r from privado.respuestas_enlace_cliente"),1);
  await db.exec("set role anon");await assert.rejects(leer(h2),/permission denied/);
 }finally{await db.close();}
});

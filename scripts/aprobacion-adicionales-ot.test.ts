import assert from "node:assert/strict";
import {test} from "node:test";
import {prepararTaller} from "./taller-fixture.ts";
import {uuid} from "./kardex-fixture.ts";
import {borradoresAdicionales} from "../src/lib/sistema/adicional-ot.ts";

test("PT-24.1: envío, espera, rechazo y aprobación parcial de adicionales",async()=>{
 const {db,ids,como,uno,ingresar,orden,avanzar}=await prepararTaller();
 const q=uuid(0xb251),a=uuid(0xb252),b=uuid(0xb253);
 const l={producto_id:null,tipo:null,descripcion:"Diagnóstico adicional",unidad:"SERV",cantidad:"1",precio:"118.00",descuento:"0.00",afectacion:"gravado"};
 try{
  const visita=await ingresar(),ot=await orden(visita);
  await como("vendedor");
  await db.query("select public.crear_cotizacion($1,$2,null,null,7,'','',$3::jsonb)",[q,visita,JSON.stringify([l])]);
  await db.query("select public.enviar_cotizacion($1)",[q]);
  await db.query("select public.aprobar_cotizacion($1,'Cliente ficticio','firma')",[q]);
  await avanzar(visita,"en_proceso",{operador_id:ids.mecanico,instrucciones:"Diagnóstico",garantia_dias:30});
  for(const id of [a,b])await db.query("select public.guardar_adicional_ot_erp($1,$2,7,'','',$3::jsonb)",[id,ot,JSON.stringify([l,{...l,descripcion:"Servicio adicional",precio:"59.00"}])]);
  const enviar=(id:string)=>db.query("select public.enviar_adicional_ot_erp($1,$2,'Revisión comercial')",[id,ot]);
  const responder=(id:string,aprobar:boolean,lineas:number[])=>db.query("select public.responder_adicional_ot_erp($1,$2,$3,$4::integer[],'Cliente ficticio','Respuesta presencial')",[id,ot,aprobar,lineas]);
  await assert.rejects(enviar(a),/Acceso denegado/);
  await como("admin");await enviar(a);await enviar(a);
  assert.equal(await uno("select estado r from public.ordenes_trabajo where id=$1",[ot]),"esperando_aprobacion");
  await assert.rejects(enviar(b),/no admite envío/);
  await assert.rejects(db.query("select public.convertir_cotizacion($1)",[q]),/conversión consolidada/);
  await assert.rejects(responder(a,true,[3]),/Selección de líneas/);
  await como("vendedor");await responder(a,false,[]);
  assert.equal(await uno("select estado r from public.ordenes_trabajo where id=$1",[ot]),"en_reparacion");
  await como("admin");await enviar(b);
  await como("mecanico");await assert.rejects(responder(b,true,[2]),/Acceso denegado/);
  await como("vendedor");await responder(b,true,[2]);await responder(b,true,[2]);
  const h=borradoresAdicionales.parse(await uno("select public.borradores_adicionales_ot_erp($1) r",[ot]));
  assert.equal(h.find(x=>x.id===a)?.estado,"rechazada");
  assert.deepEqual(h.find(x=>x.id===b)?.aprobadas,[2]);
  assert.equal(await uno("select estado r from public.cotizaciones_erp where id=$1",[q]),"aprobada");
  assert.equal(await uno("select estado r from public.ordenes_trabajo where id=$1",[ot]),"en_reparacion");
  await assert.rejects(db.query("select public.convertir_cotizacion($1)",[q]),/conversión consolidada/);
 }finally{await db.close();}
});

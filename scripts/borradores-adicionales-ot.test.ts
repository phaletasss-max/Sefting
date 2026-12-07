import assert from "node:assert/strict";
import {test} from "node:test";
import {prepararTaller} from "./taller-fixture.ts";
import {uuid} from "./kardex-fixture.ts";
import {contextoAdicional,borradoresAdicionales} from "../src/lib/sistema/adicional-ot.ts";

test("PT-24.1: borrador adicional persistente, vinculado a principal y OT sin efectos",async()=>{
 const {db,ids,como,uno,ingresar,orden,avanzar}=await prepararTaller();
 const q=uuid(0xb201),b=uuid(0xb202);
 const l={producto_id:null,tipo:null,descripcion:"Diagnóstico adicional",unidad:"SERV",cantidad:"1",precio:"118.00",descuento:"0.00",afectacion:"gravado"};
 try{
  const visita=await ingresar(),ot=await orden(visita);
  await como("vendedor");
  await db.query("select public.crear_cotizacion($1,$2,null,null,7,'','',$3::jsonb)",[q,visita,JSON.stringify([l])]);
  await db.query("select public.enviar_cotizacion($1)",[q]);
  await db.query("select public.aprobar_cotizacion($1,'Cliente ficticio','firma')",[q]);
  await avanzar(visita,"en_proceso",{operador_id:ids.mecanico,instrucciones:"Diagnóstico",garantia_dias:30});
  const ctx=contextoAdicional.parse(await uno("select public.contexto_adicional_ot_erp($1) r",[ot]));
  assert.equal(ctx.principal,q);
  const guardar=(id:string,ls:unknown)=>db.query("select public.guardar_adicional_ot_erp($1,$2,7,'','',$3::jsonb)",[id,ot,JSON.stringify(ls)]);
  await guardar(b,[l]);await guardar(b,[l]);
  await assert.rejects(guardar(b,[{...l,precio:"100.00"}]),/Identificador ya utilizado/);
  const h=borradoresAdicionales.parse(await uno("select public.borradores_adicionales_ot_erp($1) r",[ot]));
  assert.equal(h.length,1);assert.equal(h[0].principal,q);assert.equal(h[0].total,118);
  assert.equal(await uno("select estado r from public.cotizaciones_erp where id=$1",[q]),"aprobada");
  assert.equal(await uno("select count(*)::int r from public.ventas_taller where visita_id=$1",[visita]),0);
  await como("mecanico");
  await assert.rejects(db.query("select public.borradores_adicionales_ot_erp($1)",[ot]),/Acceso denegado/);
  await assert.rejects(guardar(uuid(0xb203),[l]),/Acceso denegado/);
 }finally{await db.close();}
});

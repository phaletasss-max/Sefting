import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,uuid,usuarios} from "./kardex-fixture.ts";
test("PT-29: cotización con descuento requiere autorización exacta de admin",async()=>{
 const {db,usar,superusuario}=await baseKardex();
 const id=uuid(0xA001);
 const linea={producto_id:null,tipo:null,descripcion:"Servicio ficticio",unidad:"SERV",cantidad:"1",precio:"100.00",descuento:"15.00",afectacion:"gravado"};
 try{
  await db.query("update public.perfiles set max_descuento=10 where id=$1",[usuarios.vendedor]);
  await db.exec("update public.parametros_erp set descuento_maximo_porcentaje=10");
  await usar("vendedor");
  await db.query("select public.crear_cotizacion($1,null,null,'Cliente ficticio',7,'','',$2::jsonb)",[id,JSON.stringify([linea])]);
  await assert.rejects(db.query("select public.enviar_cotizacion($1)",[id]),/requiere autorización/);
  const a=(await db.query<{r:string}>("select public.solicitar_descuento_cotizacion($1,'Descuento comercial solicitado') r",[id])).rows[0].r;
  await assert.rejects(db.query("select public.resolver_descuento_cotizacion($1,$2,true,'Aprobación de prueba')",[id,a]),/Acceso denegado/);
  await usar("admin");
  await db.query("select public.resolver_descuento_cotizacion($1,$2,true,'Aprobación de prueba')",[id,a]);
  await usar("vendedor");
  await db.query("select public.enviar_cotizacion($1)",[id]);
  const s=(await db.query<{estado:string}>("select estado from public.cotizaciones_erp where id=$1",[id])).rows[0];
  assert.equal(s.estado,"enviada");
  const otro=uuid(0xA002);
  await db.query("select public.crear_cotizacion($1,null,null,'Cliente ficticio',7,'','',$2::jsonb)",[otro,JSON.stringify([linea])]);
  const b=(await db.query<{r:string}>("select public.solicitar_descuento_cotizacion($1,'Descuento comercial solicitado') r",[otro])).rows[0].r;
  await usar("admin");
  await db.query("select public.resolver_descuento_cotizacion($1,$2,true,'Aprobación de prueba')",[otro,b]);
  await usar("vendedor");
  const revision=(await db.query<{revision:number}>("select revision from public.cotizaciones_erp where id=$1",[otro])).rows[0].revision;
  await db.query("select public.guardar_borrador($1,$2,$3,7,'','',$4::jsonb)",[otro,uuid(0xA003),revision,JSON.stringify([{...linea,descuento:"20.00"}])]);
  await assert.rejects(db.query("select public.enviar_cotizacion($1)",[otro]),/requiere autorización/);
  await usar("mecanico");
  await assert.rejects(db.query("select public.estado_descuento_cotizacion($1)",[otro]),/Acceso denegado/);
  await superusuario();
  assert.equal((await db.query<{n:number}>("select count(*)::int n from privado.autorizaciones_descuento_cotizacion")).rows[0].n,2);
 }finally{await db.close();}
});

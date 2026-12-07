import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,uuid,usuarios} from "./kardex-fixture.ts";

test("PT-29: una rebaja de catálogo solo se convierte y cobra después de autorización",async()=>{
 const {db,usar,superusuario}=await baseKardex();
 const cot=uuid(0xa241),ventaDirecta=uuid(0xa242),cobro=uuid(0xa243);
 const l={producto_id:"DESC-24",tipo:"almacenable",descripcion:"Filtro de prueba",unidad:"UND",cantidad:"1",precio:"100.00",descuento:"0",afectacion:"gravado"};
 try{
  await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DESC-24','Filtro de prueba','Prueba','Prueba','','UND','almacenable',true,50,118)");
  await db.query("update public.perfiles set max_descuento=10 where id=$1",[usuarios.vendedor]);
  await db.exec("update public.parametros_erp set descuento_maximo_porcentaje=10");
  await usar("admin");
  await comprar(db,uuid(0xa244),[{producto:"DESC-24",almacen:"principal",cantidad:"5",costo:"50"}]);
  await usar("vendedor");
  await assert.rejects(db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[ventaDirecta,JSON.stringify([{producto:"DESC-24",almacen:"principal",cantidad:"1",precio:"100"}])]),/precio mostrado/);
  await db.query("select public.crear_cotizacion($1,null,null,'Cliente ficticio',7,'','',$2::jsonb)",[cot,JSON.stringify([l])]);
  await assert.rejects(db.query("select public.enviar_cotizacion($1)",[cot]),/requiere autorización/);
  await assert.rejects(db.query("select public.convertir_cotizacion($1)",[cot]),/aprobada/);
  const a=(await db.query<{r:string}>("select public.solicitar_descuento_cotizacion($1,'Rebaja de catálogo solicitada') r",[cot])).rows[0].r;
  await usar("admin");
  await db.query("select public.resolver_descuento_cotizacion($1,$2,true,'Descuento autorizado')",[cot,a]);
  await usar("vendedor");
  await db.query("select public.enviar_cotizacion($1)",[cot]);
  await assert.rejects(db.query("select public.convertir_cotizacion($1)",[cot]),/aprobada/);
  await db.query("select public.aprobar_cotizacion($1,'Cliente ficticio','firma')",[cot]);
  const convertir=async()=>(await db.query<{r:string}>("select public.convertir_cotizacion($1) r",[cot])).rows[0].r;
  const v=await convertir();assert.equal(await convertir(),v);
  await usar("caja");
  await db.query("select public.registrar_cobro_taller($1,$2,100,'transferencia',null)",[cobro,v]);
  await db.query("select public.registrar_cobro_taller($1,$2,100,'transferencia',null)",[cobro,v]);
  const r=(await db.query<{saldo:number;total:number}>("select saldo,total from public.resumen_ventas_taller where id=$1",[v])).rows[0];
  assert.equal(Number(r.total),100);assert.equal(Number(r.saldo),0);
  await superusuario();
  assert.equal(Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='DESC-24' and almacen='principal'")).rows[0].cantidad),4);
  assert.equal((await db.query<{n:number}>("select count(*)::int n from public.ventas_taller where cotizacion_id=$1",[cot])).rows[0].n,1);
  assert.equal((await db.query<{n:number}>("select count(*)::int n from public.auditoria where tabla='autorizaciones_descuento_cotizacion' and registro_id=$1",[a])).rows[0].n,2);
 }finally{await db.close();}
});

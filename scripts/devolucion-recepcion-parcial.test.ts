import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,aprobarCompra,uuid} from "./kardex-fixture.ts";

test("PT-08.3: crédito de recepción parcial limitado a entrega real, stock y CxP al cierre",async()=>{
 const {db,usar,superusuario}=await baseKardex();
 const compra=uuid(0x8a01),proveedor=uuid(0x8a02),primera=uuid(0x8a03),segunda=uuid(0x8a04),dev=uuid(0x8a05);
 try {
  await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DPR-1','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,10,20)");
  await usar("admin");
  await db.query("select public.crear_proveedor_erp($1,'Proveedor prueba',null,null)",[proveedor]);
  await db.query("select public.crear_compra_erp($1,$2,$3)",[compra,proveedor,JSON.stringify([{producto:"DPR-1",almacen:"principal",cantidad:"5",costo:"10"}])]);
  await aprobarCompra(db,compra);
  const linea=(await db.query<{id:string}>("select id from public.lineas_compra_erp where compra_id=$1",[compra])).rows[0].id;
  const lineas=(cantidad:string)=>JSON.stringify([{linea,cantidad}]);
  const recibir=(id:string,cantidad:string)=>db.query("select public.recibir_compra_parcial_erp($1,$2,$3,'F001-1',null)",[id,compra,lineas(cantidad)]);
  const devolver=(id:string,cantidad:string,conf=true,ref="NC-001")=>db.query("select public.devolver_compra_recepcion_parcial_erp($1,$2,$3,$4,'Crédito confirmado',$5)",[id,compra,lineas(cantidad),ref,conf]);
  const opciones=async()=> (await db.query<{r:{recibida:number;devuelta:number;maximo:number}[]}>("select public.lineas_devolucion_compra_erp($1) r",[compra])).rows[0].r;
  const stock=async()=>Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='DPR-1' and almacen='principal'")).rows[0]?.cantidad??0);
  await assert.rejects(devolver(dev,"1"),/recibida y vigente/);
  await recibir(primera,"2");
  await assert.rejects(db.query("select public.devolver_compra_erp($1,$2,$3,'NC-001','Crédito confirmado')",[dev,compra,lineas("1")]),/recibida y vigente/);
  await assert.rejects(devolver(dev,"1",false),/Confirma crédito/);
  await assert.rejects(devolver(dev,"3"),/supera lo que queda/);
  await usar("caja");await assert.rejects(devolver(dev,"1"),/Acceso denegado/);
  await usar("admin");await devolver(dev,"1");await devolver(dev,"1");
  assert.equal(await stock(),1);
  assert.deepEqual((await opciones()).map(x=>[x.recibida,x.devuelta,x.maximo]),[[2,1,1]]);
  assert.equal((await db.query("select id from public.resumen_cxp_erp where id=$1",[compra])).rows.length,0);
  const pendientes=(await db.query<{r:{pendiente:number}[]}>("select public.pendientes_compra_parcial_erp($1) r",[compra])).rows[0].r;
  assert.equal(pendientes[0].pendiente,3);
  await recibir(segunda,"3");
  await devolver(dev,"1"); // reintento tras cierre: no vuelve a descontar
  assert.equal(await stock(),4);
  const cxp=(await db.query<{saldo:number;credito_devoluciones:number}>("select saldo,credito_devoluciones from public.resumen_cxp_erp where id=$1",[compra])).rows[0];
  assert.equal(Number(cxp.saldo),40);assert.equal(Number(cxp.credito_devoluciones),10);
  await superusuario();
  assert.equal((await db.query<{n:number}>("select count(*)::int n from public.movimientos_stock_erp where referencia=$1 and tipo_sunat='06'",[dev])).rows[0].n,1);
 }finally{await db.close();}
});

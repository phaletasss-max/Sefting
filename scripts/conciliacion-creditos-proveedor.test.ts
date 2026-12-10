import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,aprobarCompra,uuid} from "./kardex-fixture.ts";
import {leerConciliacionProveedor} from "../src/lib/sistema/conciliacion-proveedor.ts";

test("PT-08.3: conciliación agrupa por proveedor y no compensa ni modifica la deuda",async()=>{
 const {db,usar}=await baseKardex();
 const origen=uuid(0x8b01),destino=uuid(0x8b02),otro=uuid(0x8b03),proveedor=uuid(0x8b04);
 try{
  await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('CPV-1','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,10,20)");
  await usar("admin");
  const lineas=[{producto:"CPV-1",almacen:"principal",cantidad:"5",costo:"10"}];
  await comprar(db,origen,lineas);await comprar(db,destino,lineas);
  await db.query("select public.crear_proveedor_erp($1,'Otro proveedor',null,null)",[proveedor]);
  await db.query("select public.crear_compra_erp($1,$2,$3)",[otro,proveedor,JSON.stringify(lineas)]);
  await aprobarCompra(db,otro);
  await db.query("select public.recibir_compra_erp($1,null,null)",[otro]);
  await usar("caja");
  await db.query("select public.pagar_compra_erp($1,$2,50,'transferencia',null)",[uuid(0x8b05),origen]);
  await assert.rejects(db.query("select public.conciliacion_creditos_proveedor_erp()"),/Acceso denegado/);
  await usar("admin");
  const linea=(await db.query<{id:string}>("select id from public.lineas_compra_erp where compra_id=$1",[origen])).rows[0].id;
  await db.query("select public.devolver_compra_erp($1,$2,$3,'NC-CRED-1','Crédito confirmado')",[uuid(0x8b06),origen,JSON.stringify([{linea,cantidad:"2"}])]);
  const r=leerConciliacionProveedor((await db.query<{r:unknown}>("select public.conciliacion_creditos_proveedor_erp() r")).rows[0].r);
  assert.ok(r);assert.equal(r.cantidad,1);assert.equal(r.deuda,50);assert.equal(r.credito,20);assert.equal(r.posible,20);
  assert.equal(r.proveedores[0].ordenes.length,2);
  assert.ok(!r.proveedores[0].ordenes.some(o=>o.id===otro));
  const cuenta=(await db.query<{saldo:number}>("select saldo from public.resumen_cxp_erp where id=$1",[destino])).rows[0];
  assert.equal(Number(cuenta.saldo),50);
  await usar("vendedor");await assert.rejects(db.query("select public.conciliacion_creditos_proveedor_erp()"),/Acceso denegado/);
  await usar("mecanico");await assert.rejects(db.query("select public.conciliacion_creditos_proveedor_erp()"),/Acceso denegado/);
 }finally{await db.close();}
});
test("conciliación: rechaza totales incoherentes y acepta vacío",()=>{
 const vacio={cantidad:0,deuda:0,credito:0,posible:0,proveedores:[]};
 assert.deepEqual(leerConciliacionProveedor(vacio),vacio);
 assert.equal(leerConciliacionProveedor({...vacio,credito:1}),null);
 assert.equal(leerConciliacionProveedor({...vacio,cantidad:1}),null);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, aprobarCompra, uuid } from "./kardex-fixture.ts";
import { lineasRecepcion } from "../src/lib/sistema/recepcion-parcial.ts";

test("PT-08.2: dos recepciones suman stock una vez y cierran la orden",async()=>{
  const {db,usar,superusuario}=await baseKardex();
  const compra=uuid(0x8201), proveedor=uuid(0x8202), primera=uuid(0x8203), segunda=uuid(0x8204);
  try{
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('PAR-1','Filtro de prueba','Prueba','Prueba','','UND','almacenable',true,10,20)");
    await usar("admin");
    await db.query("select public.crear_proveedor_erp($1,'Proveedor parcial',null,null)",[proveedor]);
    await db.query("select public.crear_compra_erp($1,$2,$3)",[compra,proveedor,JSON.stringify([{producto:"PAR-1",almacen:"principal",cantidad:"5",costo:"10"}])]);
    await aprobarCompra(db,compra);
    const linea=(await db.query<{id:string}>("select id from public.lineas_compra_erp where compra_id=$1",[compra])).rows[0].id;
    const recibir=(id:string,cantidad:string,referencia:string|null=null,lineaId=linea)=>db.query<{r:{id:string;completa:boolean}}>("select public.recibir_compra_parcial_erp($1,$2,$3,$4,null) r",[id,compra,JSON.stringify([{linea:lineaId,cantidad}]),referencia]);
    const stock=async()=>Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='PAR-1' and almacen='principal'")).rows[0]?.cantidad??0);
    await usar("vendedor");
    await assert.rejects(recibir(primera,"2"),/Acceso denegado/);
    await usar("admin");
    await assert.rejects(recibir(primera,"2",null,uuid(0x8299)),/no pertenece/);
    assert.equal((await recibir(primera,"2")).rows[0].r.completa,false);
    assert.equal((await recibir(primera,"2")).rows[0].r.completa,false);
    assert.equal(await stock(),2);
    await assert.rejects(recibir(primera,"3"),/otra recepción/);
    await assert.rejects(recibir(segunda,"4"),/supera lo pendiente/);
    await assert.rejects(db.query("select public.recibir_compra_erp($1,null,null)",[compra]),/recepciones parciales/);
    await assert.rejects(db.query("select public.anular_compra_erp($1,'Prueba de anulación')",[compra]),/recepciones parciales/);
    await assert.rejects(db.query("select public.devolver_compra_borrador($1,'Prueba de corrección')",[compra]),/recepciones parciales/);
    const p=(await db.query<{r:{pendiente:number}[]}>("select public.pendientes_compra_parcial_erp($1) r",[compra])).rows[0].r;
    assert.equal(p[0].pendiente,3);
    assert.equal((await db.query("select id from public.resumen_cxp_erp where id=$1",[compra])).rows.length,0);
    assert.equal((await recibir(segunda,"3","F001-820")).rows[0].r.completa,true);
    assert.equal((await recibir(segunda,"3","F001-820")).rows[0].r.completa,true);
    assert.equal(await stock(),5);
    assert.equal(Number((await db.query<{saldo:number}>("select saldo from public.resumen_cxp_erp where id=$1",[compra])).rows[0].saldo),50);
    await superusuario();
    assert.equal((await db.query<{n:number}>("select count(*)::int n from privado.recepcion_lineas_erp")).rows[0].n,2);
  }finally{await db.close();}
});

test("formulario omite cero y rechaza líneas repetidas",()=>{
  const f=new FormData();
  f.append("linea",uuid(0x8205));f.append("cantidad","0");
  f.append("linea",uuid(0x8206));f.append("cantidad","1.125");
  assert.deepEqual(lineasRecepcion(f),[{linea:uuid(0x8206),cantidad:"1.125"}]);
  f.append("linea",uuid(0x8206));f.append("cantidad","1");
  assert.equal(lineasRecepcion(f),null);
});

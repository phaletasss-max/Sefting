import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,aprobarCompra,uuid} from "./kardex-fixture.ts";
import {historialRecepciones,pendientesRecepcion,claveRecepcion} from "../src/lib/sistema/recepcion-parcial.ts";

test("PT-08.2: almacén recibe dos entregas sin costos, historial y kardex concilian",async()=>{
 const {db,usar,superusuario}=await baseKardex();
 const almacen=uuid(0x8231),compra=uuid(0x8232),proveedor=uuid(0x8233);
 try{
  await db.query("insert into auth.users(id) values($1)",[almacen]);
  await db.query("insert into public.perfiles(id,nombre,rol,debe_cambiar_password) values($1,'Almacén ficticio','almacen',false)",[almacen]);
  await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('PAR-H','Filtro ficticio','Prueba','Prueba','','UND','almacenable',true,10,20)");
  await usar("admin");
  await db.query("select public.crear_proveedor_erp($1,'Proveedor parcial',null,null)",[proveedor]);
  await db.query("select public.crear_compra_erp($1,$2,$3)",[compra,proveedor,JSON.stringify([{producto:"PAR-H",almacen:"principal",cantidad:"5",costo:"10"}])]);
  await aprobarCompra(db,compra);
  await db.exec("reset role; set role authenticated");
  await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[almacen,JSON.stringify({aal:"aal1"})]);
  const lista=async()=>(await db.query<{r:{id:string;lineas:unknown[]}[]}>("select public.compras_por_recibir_erp() r")).rows[0].r;
  const a=await lista();assert.equal(a.length,1);
  assert.doesNotMatch(JSON.stringify(a),/costo|total|subtotal|importe/);
  const l=pendientesRecepcion.parse(a[0].lineas),linea=l[0].id;
  const recibir=(id:string,cantidad:string,ref:string)=>db.query("select public.recibir_compra_parcial_erp($1,$2,$3,$4,null)",[id,compra,JSON.stringify([{linea,cantidad}]),ref]);
  await recibir(uuid(0x8234),"2","GUIA-1");await recibir(uuid(0x8234),"2","GUIA-1");
  const b=pendientesRecepcion.parse((await lista())[0].lineas);
  assert.deepEqual([b[0].pedida,b[0].recibida,b[0].pendiente],[5,2,3]);
  assert.notEqual(claveRecepcion(compra,l),claveRecepcion(compra,b));
  await recibir(uuid(0x8235),"3","GUIA-2");
  assert.equal((await lista()).length,0);
  const h=historialRecepciones.parse((await db.query<{r:unknown}>("select public.historial_recepciones_compra_erp($1) r",[compra])).rows[0].r);
  assert.equal(h.cantidad,2);assert.equal(h.recepciones.filter(r=>r.completa).length,1);
  assert.equal(h.recepciones.reduce((sum,r)=>sum+r.lineas[0].cantidad,0),5);
  assert.doesNotMatch(JSON.stringify(h),/costo|total|subtotal|importe/);
  await usar("vendedor");
  await assert.rejects(db.query("select public.historial_recepciones_compra_erp($1)",[compra]),/Acceso denegado/);
  await superusuario();
  assert.equal(Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='PAR-H' and almacen='principal'")).rows[0].cantidad),5);
 }finally{await db.close();}
});

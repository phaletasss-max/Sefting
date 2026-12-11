import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,uuid} from "./kardex-fixture.ts";
test("PT-09.2: dos devoluciones, límite acumulado y un único saldo por venta",async()=>{
 const {db,usar,superusuario}=await baseKardex();
 const venta=uuid(0x9911),a=uuid(0x9912),b=uuid(0x9913),stale=uuid(0x9914);
 try{
  await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DVP-8','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,6,11.80)");
  await usar("admin");
  await comprar(db,uuid(0x9915),[{producto:"DVP-8",almacen:"principal",cantidad:"5",costo:"6"}]);
  await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[venta,JSON.stringify([{producto:"DVP-8",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
  const l=(await db.query<{id:string}>("select id from public.ventas_taller_items where venta_id=$1",[venta])).rows[0];
  const guardar=(id:string,cantidad:number)=>db.query("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de prueba',$3::jsonb)",[id,venta,JSON.stringify([{linea_id:l.id,cantidad,devolver_stock:true}])]);
  await guardar(a,1000);await guardar(stale,1000);
  await superusuario();
  await db.exec("update privado.control_devoluciones_parciales_erp set habilitado=true");
  await usar("admin");
  const confirmar=(id:string)=>db.query("select public.confirmar_devolucion_parcial_erp($1,$2,true)",[id,venta]);
  await confirmar(a);await confirmar(a);
  const historial=(await db.query<{r:{propuesta:{id:string};ejecutada:string|null;motivo_bloqueo:string|null}[]}>("select public.solicitudes_devolucion_parcial_erp($1) r",[venta])).rows[0].r;
  assert.ok(historial.find(x=>x.propuesta.id===a)?.ejecutada);
  assert.equal(historial.find(x=>x.propuesta.id===a)?.motivo_bloqueo,null);
  assert.match(historial.find(x=>x.propuesta.id===stale)?.motivo_bloqueo??"",/La venta cambió/);
  await assert.rejects(confirmar(stale),/venta cambió/);
  await guardar(b,1000);await confirmar(b);
  await assert.rejects(guardar(uuid(0x9916),2000),/fuera de la venta/);
  await guardar(uuid(0x9917),1000); // se permite preparar cierre; no se aplica todavía
  const r=(await db.query<{total_neto:number;saldo:number}>("select total_neto,saldo from public.resumen_ventas_taller where id=$1",[venta])).rows;
  assert.equal(r.length,1);assert.deepEqual([Number(r[0].total_neto),Number(r[0].saldo)],[11.8,11.8]);
  const c=(await db.query<{venta_neta:number;costo_total:number;utilidad_bruta:number}>("select venta_neta,costo_total,utilidad_bruta from public.costo_ventas_erp where venta_id=$1",[venta])).rows;
  assert.equal(c.length,1);assert.deepEqual([Number(c[0].venta_neta),Number(c[0].costo_total),Number(c[0].utilidad_bruta)],[10,6,4]);
  const d=(await db.query<{r:{ventas_anio:number;cxc_pendiente:number}}>("select public.dashboard_erp('demo',extract(year from now() at time zone 'America/Lima')::int) r")).rows[0].r;
  assert.equal(d.ventas_anio,11.8);assert.equal(d.cxc_pendiente,11.8);
  await usar("caja");
  await assert.rejects(db.query("select public.registrar_cobro_taller($1,$2,11.81,'transferencia',null)",[uuid(0x9918),venta]),/excede el saldo/);
  await db.query("select public.registrar_cobro_taller($1,$2,11.8,'transferencia',null)",[uuid(0x9919),venta]);
  await usar("admin");
  await assert.rejects(confirmar(uuid(0x9917)),/venta cambió/);
  await guardar(uuid(0x991a),1000);
  await assert.rejects(confirmar(uuid(0x991a)),/Reembolso no efectivo/);
  await superusuario();
  assert.equal(Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='DVP-8' and almacen='principal'")).rows[0].cantidad),4);
 }finally{await db.close();}
});

test("PT-09.2: cierre acumulado sin cobro conserva venta original y devuelve última unidad una vez",async()=>{
 const {db,usar,superusuario}=await baseKardex();
 const venta=uuid(0x9921),a=uuid(0x9922),b=uuid(0x9923);
 try{
  await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DVP-9','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,6,11.80)");
  await usar("admin");
  await comprar(db,uuid(0x9924),[{producto:"DVP-9",almacen:"principal",cantidad:"5",costo:"6"}]);
  await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[venta,JSON.stringify([{producto:"DVP-9",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
  const l=(await db.query<{id:string}>("select id from public.ventas_taller_items where venta_id=$1",[venta])).rows[0];
  const guardar=(id:string,cantidad:number)=>db.query("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de prueba',$3::jsonb)",[id,venta,JSON.stringify([{linea_id:l.id,cantidad,devolver_stock:true}])]);
  await assert.rejects(guardar(b,3000),/devolución total/);
  await guardar(a,2000);
  await superusuario();await db.exec("update privado.control_devoluciones_parciales_erp set habilitado=true");await usar("admin");
  const confirmar=(id:string)=>db.query("select public.confirmar_devolucion_parcial_erp($1,$2,true)",[id,venta]);
  await confirmar(a);await guardar(b,1000);await confirmar(b);await confirmar(b);
  const r=(await db.query<{total_neto:number;saldo:number}>("select total_neto,saldo from public.resumen_ventas_taller where id=$1",[venta])).rows[0];
  assert.equal(Number(r.total_neto),0);assert.equal(Number(r.saldo),0);
  const v=(await db.query<{total:number;anulada:string|null}>("select total,anulada from public.ventas_taller where id=$1",[venta])).rows[0];
  assert.equal(Number(v.total),35.4);assert.equal(v.anulada,null);
  const c=(await db.query<{venta_neta:number;costo_total:number;utilidad_bruta:number}>("select venta_neta,costo_total,utilidad_bruta from public.costo_ventas_erp where venta_id=$1",[venta])).rows[0];
  assert.deepEqual([Number(c.venta_neta),Number(c.costo_total),Number(c.utilidad_bruta)],[0,0,0]);
  await assert.rejects(guardar(uuid(0x9925),1000),/fuera de la venta/);
  await usar("caja");await assert.rejects(db.query("select public.registrar_cobro_taller($1,$2,0.01,'efectivo',null)",[uuid(0x9926),venta]),/excede el saldo/);
  await superusuario();
  assert.equal(Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='DVP-9' and almacen='principal'")).rows[0].cantidad),5);
 }finally{await db.close();}
});

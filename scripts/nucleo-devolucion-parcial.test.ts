import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,uuid} from "./kardex-fixture.ts";

test("PT-09.2: núcleo privado, devolución al costo original, caja e idempotencia",async()=>{
  const {db,usar,superusuario}=await baseKardex();
  const venta=uuid(0x9411),solicitud=uuid(0x9412),turno=uuid(0x9413);
  try{
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DVP-2','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,10,11.80)");
    await usar("admin");
    await comprar(db,uuid(0x9414),[{producto:"DVP-2",almacen:"principal",cantidad:"5",costo:"10"}]);
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[venta,JSON.stringify([{producto:"DVP-2",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
    await comprar(db,uuid(0x9415),[{producto:"DVP-2",almacen:"principal",cantidad:"2",costo:"20"}]);
    await db.query("select public.abrir_turno_caja($1,0)",[turno]);
    await db.query("select public.registrar_cobro_taller($1,$2,30,'efectivo',null)",[uuid(0x9416),venta]);
    const ctx=(await db.query<{r:{lineas:{id:string;origen_id:string}[]}}>("select public.contexto_devolucion_parcial_erp($1) r",[venta])).rows[0].r;
    const lineas=[{linea_id:ctx.lineas[0].id,cantidad:1000,devolver_stock:true}];
    await db.query("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de prueba',$3::jsonb)",[solicitud,venta,JSON.stringify(lineas)]);
    const ejecutar=()=>db.query("select privado.ejecutar_devolucion_parcial_erp($1)",[solicitud]);
    await assert.rejects(ejecutar(),/permission denied/);
    await superusuario();
    await ejecutar();
    await ejecutar();
    const saldo=(await db.query<{cantidad:number;valor:number}>("select cantidad,valor from public.saldos_stock_erp where producto_id='DVP-2' and almacen='principal'")).rows[0];
    assert.equal(Number(saldo.cantidad),5);
    assert.equal(Number(saldo.valor),70);
    const d=(await db.query<{reembolso_cent:number;reduccion_deuda_cent:number}>("select reembolso_cent,reduccion_deuda_cent from privado.devoluciones_parciales_erp where id=$1",[solicitud])).rows[0];
    assert.equal(Number(d.reembolso_cent),640);
    assert.equal(Number(d.reduccion_deuda_cent),540);
    const m=(await db.query<{costo_unitario:number;origen_id:string}>("select m.costo_unitario,m.origen_id from privado.devoluciones_parciales_lineas_erp l join public.movimientos_stock_erp m on m.id=l.movimiento_id where l.devolucion_id=$1",[solicitud])).rows[0];
    assert.equal(Number(m.costo_unitario),10);
    assert.equal(m.origen_id,ctx.lineas[0].origen_id);
    const retiro=(await db.query<{importe:number}>("select importe from public.caja_movimientos m join privado.devoluciones_parciales_erp d on d.movimiento_caja_id=m.id where d.id=$1",[solicitud])).rows[0];
    assert.equal(Number(retiro.importe),6.4);
    assert.equal(Number((await db.query<{importe_cent:number}>("select sum(importe_cent) importe_cent from privado.devoluciones_parciales_cobros_erp where devolucion_id=$1",[solicitud])).rows[0].importe_cent),640);
    await usar("admin");
    await assert.rejects(db.query("select public.registrar_cobro_taller($1,$2,1,'efectivo',null)",[uuid(0x9417),venta]),/flujo de conciliación/);
    await superusuario();
    await assert.rejects(db.query("update public.ventas_taller set moneda='USD' where id=$1",[venta]),/flujo de conciliación/);
  }finally{await db.close();}
});
test("PT-09.2: snapshot obsoleto rechaza ejecución sin tocar stock",async()=>{
  const {db,usar,superusuario}=await baseKardex();
  const venta=uuid(0x9421),solicitud=uuid(0x9422);
  try{
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DVP-3','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,10,11.80)");
    await usar("admin");
    await comprar(db,uuid(0x9423),[{producto:"DVP-3",almacen:"principal",cantidad:"5",costo:"10"}]);
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[venta,JSON.stringify([{producto:"DVP-3",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
    const l=(await db.query<{id:string}>("select id from public.ventas_taller_items where venta_id=$1",[venta])).rows[0];
    await db.query("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de prueba',$3::jsonb)",[solicitud,venta,JSON.stringify([{linea_id:l.id,cantidad:1000,devolver_stock:true}])]);
    await db.query("select public.registrar_cobro_taller($1,$2,1,'transferencia',null)",[uuid(0x9424),venta]);
    await superusuario();
    await assert.rejects(db.query("select privado.ejecutar_devolucion_parcial_erp($1)",[solicitud]),/venta cambió/);
    assert.equal((await db.query<{n:number}>("select count(*)::int n from privado.devoluciones_parciales_erp")).rows[0].n,0);
    assert.equal(Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='DVP-3' and almacen='principal'")).rows[0].cantidad),2);
  }finally{await db.close();}
});

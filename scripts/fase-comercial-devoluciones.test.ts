import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,uuid} from "./kardex-fixture.ts";
test("fase comercial: interruptor apagado, aprobación admin, trazabilidad y bloqueo de doble devolución",async()=>{
 const {db,usar,superusuario}=await baseKardex();
 const venta=uuid(0x9811),solicitud=uuid(0x9812);
 try{
  await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DVP-7','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,6,11.80)");
  await usar("admin");
  await comprar(db,uuid(0x9813),[{producto:"DVP-7",almacen:"principal",cantidad:"5",costo:"6"}]);
  await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[venta,JSON.stringify([{producto:"DVP-7",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
  const l=(await db.query<{id:string}>("select id from public.ventas_taller_items where venta_id=$1",[venta])).rows[0];
  await usar("caja");
  await db.query("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de prueba',$3::jsonb)",[solicitud,venta,JSON.stringify([{linea_id:l.id,cantidad:1000,devolver_stock:true}])]);
  const confirmar=(ok=true,v=venta)=>db.query("select public.confirmar_devolucion_parcial_erp($1,$2,$3)",[solicitud,v,ok]);
  await assert.rejects(confirmar(),/Acceso denegado/);
  await usar("admin");
  await assert.rejects(confirmar(),/deshabilitada/);
  await assert.rejects(confirmar(false),/Confirma/);
  await assert.rejects(confirmar(true,uuid(0x9899)),/no encontrada/);
  await superusuario();
  await db.exec("update privado.control_devoluciones_parciales_erp set habilitado=true,motivo='Solo fixture PGlite',actualizado=now()");
  await usar("admin");
  await confirmar();await confirmar();
  const r=(await db.query<{r:{ejecutada:string}[]}>("select public.solicitudes_devolucion_parcial_erp($1) r",[venta])).rows[0].r;
  assert.ok(r[0].ejecutada);
  await assert.rejects(db.query("select public.anular_venta_mostrador($1,'Anulación de prueba')",[venta]),/flujo de conciliación/);
  const s=(await db.query<{saldo:number;total_neto:number}>("select saldo,total_neto from public.resumen_ventas_taller where id=$1",[venta])).rows[0];
  assert.deepEqual([Number(s.saldo),Number(s.total_neto)],[23.6,23.6]);
  await superusuario();
  assert.equal(Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='DVP-7' and almacen='principal'")).rows[0].cantidad),3);
 }finally{await db.close();}
});

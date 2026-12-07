import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,uuid} from "./kardex-fixture.ts";
import {construirCuenta} from "../src/lib/sistema/estado-cuenta.ts";

test("PT-09.2: CxC histórico y estado de cuenta separan ajuste y reembolso",async()=>{
  const {db,usar,superusuario}=await baseKardex();
  const venta=uuid(0x9511),solicitud=uuid(0x9512),cliente=uuid(0x9513);
  try{
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DVP-4','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,10,11.80)");
    await db.query("insert into public.clientes(id,nombre,activo) values($1,'Cliente devolución de prueba',true)",[cliente]);
    await usar("admin");
    await comprar(db,uuid(0x9514),[{producto:"DVP-4",almacen:"principal",cantidad:"5",costo:"10"}]);
    await db.query("select public.crear_venta_mostrador($1,$2,$3::jsonb)",[venta,cliente,JSON.stringify([{producto:"DVP-4",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
    await db.query("select public.registrar_cobro_taller($1,$2,10,'transferencia',null)",[uuid(0x9515),venta]);
    const l=(await db.query<{id:string}>("select id from public.ventas_taller_items where venta_id=$1",[venta])).rows[0];
    await superusuario();
    await db.query("update public.ventas_taller set registrada=now()-interval '2 days' where id=$1",[venta]);
    await db.query("update public.ventas_taller_cobros set registrado=now()-interval '2 days' where venta_id=$1",[venta]);
    await usar("admin");
    await db.query("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de prueba',$3::jsonb)",[solicitud,venta,JSON.stringify([{linea_id:l.id,cantidad:1000,devolver_stock:true}])]);
    const consultar=(corte:string)=>db.query<{r:{total:number}}>("select public.cuentas_por_cobrar_erp('demo',"+corte+",'Cliente devolución de prueba',null,25,0) r");
    assert.equal((await consultar("null")).rows[0].r.total,25.4);
    await superusuario();
    await db.query("select privado.ejecutar_devolucion_parcial_erp($1)",[solicitud]);
    await usar("caja");
    assert.equal((await consultar("(now() at time zone 'America/Lima')::date-1")).rows[0].r.total,25.4);
    assert.equal((await consultar("null")).rows[0].r.total,13.6);
    const cuenta=construirCuenta((await db.query<{r:unknown}>("select public.estado_cuenta_cliente($1,null,null) r",[cliente])).rows[0].r);
    assert.ok(cuenta);
    assert.equal(cuenta.saldo,1360);
    assert.equal(cuenta.totales.ajustesDevolucionParcial,1180);
    assert.equal(cuenta.totales.devoluciones,0);
    assert.equal(cuenta.movimientos.filter(m=>m.tipo==="ajuste_devolucion_parcial").length,1);
    assert.equal(cuenta.movimientos.filter(m=>m.tipo==="reembolso_parcial").length,0);
    await usar("mecanico");
    await assert.rejects(consultar("null"),/Acceso denegado/);
  }finally{await db.close();}
});

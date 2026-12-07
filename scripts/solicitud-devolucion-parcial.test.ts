import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex,comprar,uuid } from "./kardex-fixture.ts";
import { calcularDevolucionParcial } from "../src/lib/sistema/devolucion-parcial-venta.ts";
import { propuestaDevolucion } from "../src/lib/sistema/solicitud-devolucion.ts";
test("PT-09.2: propuesta persistente sin efectos, costo original trazado y permisos",async()=>{
  const {db,usar,superusuario}=await baseKardex();
  const venta=uuid(0x9201),id=uuid(0x9202);
  try{
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DV-P','Filtro de prueba','Prueba','Prueba','','UND','almacenable',true,10,11.80)");
    await usar("admin");
    await comprar(db,uuid(0x9203),[{producto:"DV-P",almacen:"principal",cantidad:"5",costo:"10"}]);
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[venta,JSON.stringify([{producto:"DV-P",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
    await db.query("select public.registrar_cobro_taller($1,$2,30,'transferencia',null)",[uuid(0x9204),venta]);
    await usar("caja");
    const ctx=(await db.query<{r:{lineas:{id:string}[]}}>("select public.contexto_devolucion_parcial_erp($1) r",[venta])).rows[0].r;
    const lineas=[{linea_id:ctx.lineas[0].id,cantidad:1000,devolver_stock:true}];
    const guardar=(req:string,ls:unknown=lineas)=>db.query<{r:unknown}>("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Revisión de devolución',$3::jsonb) r",[req,venta,JSON.stringify(ls)]);
    const r=propuestaDevolucion.parse((await guardar(id)).rows[0].r);
    const puro=calcularDevolucionParcial(ctx,lineas);
    assert.ok(puro.ok);
    assert.equal(r.total,puro.total);
    assert.equal(r.reembolso,640);
    assert.equal(r.reduccion_deuda,540);
    assert.deepEqual((await guardar(id)).rows[0].r,r);
    await assert.rejects(guardar(id,[{...lineas[0],cantidad:2000}]),/otra propuesta/);
    await assert.rejects(guardar(uuid(0x9205),[{...lineas[0],cantidad:4000}]),/fuera de la venta/);
    await usar("vendedor");
    await assert.rejects(guardar(uuid(0x9206)),/Acceso denegado/);
    await superusuario();
    assert.equal(Number((await db.query<{cantidad:number}>("select cantidad from public.saldos_stock_erp where producto_id='DV-P' and almacen='principal'")).rows[0].cantidad),2);
    assert.equal((await db.query<{n:number}>("select count(*)::int n from privado.solicitudes_devolucion_parcial_erp")).rows[0].n,1);
    assert.equal(Number((await db.query<{saldo:number}>("select saldo from public.resumen_ventas_taller where id=$1",[venta])).rows[0].saldo),5.4);
  }finally{await db.close();}
});

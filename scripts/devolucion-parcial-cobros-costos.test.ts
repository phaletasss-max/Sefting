import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,uuid} from "./kardex-fixture.ts";

test("PT-09.2: cobro posterior en PEN y utilidad con o sin reposición física",async()=>{
  const {db,usar,superusuario}=await baseKardex();
  try{
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DVP-6','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,6,11.80)");
    await usar("admin");
    await comprar(db,uuid(0x9710),[{producto:"DVP-6",almacen:"principal",cantidad:"10",costo:"6"}]);
    for(const [n,stock] of [[0,true],[1,false]] as const){
      const venta=uuid(0x9711+n),solicitud=uuid(0x9721+n);
      await usar("admin");
      await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[venta,JSON.stringify([{producto:"DVP-6",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
      await db.query("select public.registrar_cobro_taller($1,$2,10,'transferencia',null)",[uuid(0x9731+n),venta]);
      const l=(await db.query<{id:string}>("select id from public.ventas_taller_items where venta_id=$1",[venta])).rows[0];
      await db.query("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de prueba',$3::jsonb)",[solicitud,venta,JSON.stringify([{linea_id:l.id,cantidad:1000,devolver_stock:stock}])]);
      await superusuario();
      await db.query("select privado.ejecutar_devolucion_parcial_erp($1)",[solicitud]);
      await usar("admin");
      const c=(await db.query<{venta_neta:number;costo_total:number;utilidad_bruta:number;costo_recuperado:number}>("select venta_neta,costo_total,utilidad_bruta,costo_recuperado from public.costo_ventas_erp where venta_id=$1",[venta])).rows[0];
      assert.deepEqual([Number(c.venta_neta),Number(c.costo_total),Number(c.utilidad_bruta),Number(c.costo_recuperado)],[20,stock?12:18,stock?8:2,stock?6:0]);
      const ctx=(await db.query<{r:{lineas:{devuelta:number}[]}}>("select public.contexto_devolucion_parcial_erp($1) r",[venta])).rows[0].r;
      assert.equal(ctx.lineas[0].devuelta,1000);
      await usar("caja");
      const cobrar=(id:string,importe:string)=>db.query("select public.registrar_cobro_taller($1,$2,$3,'transferencia',null)",[id,venta,importe]);
      await assert.rejects(cobrar(uuid(0x9741+n),"13.61"),/excede el saldo/);
      await cobrar(uuid(0x9741+n),"13.60");
      await cobrar(uuid(0x9741+n),"13.60");
      await assert.rejects(cobrar(uuid(0x9751+n),"0.01"),/excede el saldo/);
      const r=(await db.query<{saldo:number;total:number;total_neto:number}>("select saldo,total,total_neto from public.resumen_ventas_taller where id=$1",[venta])).rows[0];
      assert.deepEqual([Number(r.saldo),Number(r.total),Number(r.total_neto)],[0,35.4,23.6]);
      assert.equal((await db.query("select * from public.costos_recuperados_devolucion_erp")).rows.length,0);
      assert.equal((await db.query("select * from public.costo_ventas_erp")).rows.length,0);
    }
  }finally{await db.close();}
});

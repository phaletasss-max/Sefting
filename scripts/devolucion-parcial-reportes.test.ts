import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,uuid} from "./kardex-fixture.ts";
import {periodoActualLima} from "../src/lib/sistema/regimen.ts";

test("PT-09.2: documentos originales, listado neto, CxC, dashboard y reportes concilian",async()=>{
  const {db,usar,superusuario}=await baseKardex();
  const venta=uuid(0x9611),solicitud=uuid(0x9612);
  try{
    const vistas=(await db.query<{relname:string;reloptions:string[]}>(
      `select c.relname,c.reloptions from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relkind='v' and c.relname=any($1::text[]) order by c.relname`,
      [["acumulado_devolucion_erp","ajustes_devolucion_parcial_erp","costos_recuperados_devolucion_erp","empresa_logo_publico","empresa_publica","ventas_demo_ruc_erp"]],
    )).rows;
    assert.equal(vistas.length,6);
    assert.ok(vistas.every(v=>v.reloptions?.includes("security_invoker=true")));
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DVP-5','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,10,11.80)");
    await usar("admin");
    await comprar(db,uuid(0x9613),[{producto:"DVP-5",almacen:"principal",cantidad:"5",costo:"10"}]);
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[venta,JSON.stringify([{producto:"DVP-5",almacen:"principal",cantidad:"3",precio:"11.80"}])]);
    await db.query("select public.registrar_cobro_taller($1,$2,10,'transferencia',null)",[uuid(0x9614),venta]);
    const l=(await db.query<{id:string}>("select id from public.ventas_taller_items where venta_id=$1",[venta])).rows[0];
    await db.query("select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de prueba',$3::jsonb)",[solicitud,venta,JSON.stringify([{linea_id:l.id,cantidad:1000,devolver_stock:true}])]);
    await superusuario();
    await db.query("select privado.ejecutar_devolucion_parcial_erp($1)",[solicitud]);
    await usar("admin");
    const resumen=(await db.query<{total:number;total_neto:number;saldo:number;ajuste_parcial:number}>("select total,total_neto,saldo,ajuste_parcial from public.resumen_ventas_taller where id=$1",[venta])).rows[0];
    assert.equal(Number(resumen.total),35.4);
    assert.equal(Number(resumen.total_neto),23.6);
    assert.equal(Number(resumen.saldo),13.6);
    assert.equal(Number(resumen.ajuste_parcial),11.8);
    const costoRecuperado=(await db.query<{costo_recuperado:number}>(
      "select costo_recuperado from public.costos_recuperados_devolucion_erp where venta_id=$1",[venta],
    )).rows;
    assert.equal(costoRecuperado.length,1);
    assert.ok(Number(costoRecuperado[0].costo_recuperado)>0);
    const dashboard=(await db.query<{r:{ventas_anio:number;cxc_pendiente:number;top_productos:{cantidad:number;base:number}[]}}>("select public.dashboard_erp('demo',extract(year from now() at time zone 'America/Lima')::int) r")).rows[0].r;
    assert.equal(dashboard.ventas_anio,23.6);
    assert.equal(dashboard.cxc_pendiente,13.6);
    assert.equal(dashboard.top_productos[0].cantidad,2);
    assert.equal(dashboard.top_productos[0].base,20);
    const ger=(await db.query<{r:{total:number;base_cabeceras:number;base_lineas:number}}>("select public.reportes_ventas_gerencia('demo',$1) r",[periodoActualLima()])).rows[0].r;
    assert.deepEqual([ger.total,ger.base_cabeceras,ger.base_lineas],[23.6,20,20]);
    const mec=(await db.query<{r:{total:number}}>("select public.reportes_ventas_mecanicos('demo',$1) r",[periodoActualLima()])).rows[0].r;
    assert.equal(mec.total,23.6);
    await usar("vendedor");
    const listado=(await db.query<{total_neto:number;saldo:number}>("select total_neto,saldo from public.ventas_demo_ruc_erp where id=$1",[venta])).rows[0];
    assert.equal(Number(listado.total_neto),23.6);
    assert.equal(Number(listado.saldo),13.6);
    assert.equal((await db.query("select * from public.costos_recuperados_devolucion_erp where venta_id=$1",[venta])).rows.length,0);
    assert.equal((await db.query("select * from public.ajustes_devolucion_parcial_erp where venta_id=$1",[venta])).rows.length,1);
    await usar("mecanico");
    assert.equal((await db.query("select * from public.ajustes_devolucion_parcial_erp")).rows.length,0);
  }finally{await db.close();}
});

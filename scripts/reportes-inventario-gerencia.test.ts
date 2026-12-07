import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";
import { periodoActualLima } from "../src/lib/sistema/regimen.ts";
import { reporteInventario, hojasInventario, renderInventario } from "../src/lib/sistema/reportes-inventario.ts";

test("PT-13.3: rotación neta por producto y stock crítico con kardex",async()=>{
  const {db,usar,superusuario}=await baseKardex();
  const periodo=periodoActualLima();
  const consultar=()=>db.query<{r:unknown}>("select public.reportes_inventario_gerencia($1) r",[periodo]);
  try {
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista,stock_minimo,stock_maximo) values ('ROT-1','Filtro de prueba','Prueba','Prueba','','UND','almacenable',true,10,20,8,12)");
    await usar("admin");
    await comprar(db,uuid(0x1381),[{producto:"ROT-1",almacen:"principal",cantidad:"10",costo:"10"}]);
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)",[uuid(0x1382),JSON.stringify([{producto:"ROT-1",almacen:"principal",cantidad:"2",precio:"20"}])]);
    const r=reporteInventario.parse((await consultar()).rows[0].r);
    assert.equal(r.total_rotacion,1);
    assert.equal(r.rotacion[0].inicial,0);
    assert.equal(r.rotacion[0].final,8);
    assert.equal(r.rotacion[0].neto,2);
    assert.equal(r.rotacion[0].rotacion,0.5);
    assert.equal(r.total_criticos,1);
    assert.equal(r.criticos[0].disponible,8);
    assert.equal(r.criticos[0].sugerido,4);
    assert.equal(hojasInventario(r).length,3);
    assert.ok((await PDFDocument.load(await renderInventario(r))).getPageCount()>0);
    await db.query("select public.anular_venta_mostrador($1,'Venta anulada de prueba')",[uuid(0x1382)]);
    const rev=reporteInventario.parse((await consultar()).rows[0].r);
    assert.equal(rev.rotacion[0].retornos,2);
    assert.equal(rev.rotacion[0].neto,0);
    assert.equal(rev.total_criticos,0);
    for(const rol of ["caja","vendedor","mecanico"] as const){
      await usar(rol);
      await assert.rejects(consultar(),/Acceso denegado/);
    }
    await superusuario();
    await db.exec("set role anon");
    await assert.rejects(consultar(),/permission denied/);
  } finally {await db.close();}
});

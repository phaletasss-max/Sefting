import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { prepararTaller, ids } from "./taller-fixture.ts";
import { uuid } from "./kardex-fixture.ts";
import { periodoActualLima } from "../src/lib/sistema/regimen.ts";
import { reporteMecanicos, reporteMecanicosCuadra, hojasMecanicos, renderMecanicos } from "../src/lib/sistema/reportes-mecanicos.ts";
test("PT-13.3: una venta por responsable o grupo sin duplicar por asignaciones múltiples",async()=>{
  const {db,como,ingresar,avanzar,orden}=await prepararTaller();
  const consultar=(vista="demo")=>db.query<{r:unknown}>("select public.reportes_ventas_mecanicos($1,$2) r",[vista,periodoActualLima()]);
  try{
    const v1=await ingresar(), v2=await ingresar();
    for(const v of [v1,v2]){
      await avanzar(v,"cotizado",{descripcion:"Diagnóstico",subtotal:100});
      await avanzar(v,"aprobado");
      await db.query("select public.crear_venta_taller($1,$2::jsonb)",[v,JSON.stringify([{tipo:"servicio",descripcion:"Diagnóstico",cantidad:"1",precio:"100"}])]);
    }
    await db.query("select public.asignar_mecanicos_ot($1,$2,$3)",[await orden(v1),[ids.mecanico,ids.otro],ids.mecanico]);
    await db.exec("reset role");
    await db.query("insert into public.ventas_taller(id,cliente,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values($1,'Mostrador prueba',50,9,now(),$2,'{}')",[uuid(0x1391),ids.admin]);
    await como("admin");
    const r=reporteMecanicos.parse((await consultar()).rows[0].r);
    assert.equal(r.ventas,3);
    assert.equal(r.total,295);
    assert.equal(r.grupos.length,3);
    assert.equal(r.grupos.find(g=>g.grupo==="responsable")?.responsable_id,ids.mecanico);
    assert.equal(r.grupos.find(g=>g.grupo==="responsable")?.total,118);
    assert.equal(r.grupos.find(g=>g.grupo==="sin_responsable")?.total,118);
    assert.equal(r.grupos.find(g=>g.grupo==="mostrador")?.total,59);
    assert.ok(reporteMecanicosCuadra(r));
    assert.equal(hojasMecanicos(r).length,2);
    assert.ok((await PDFDocument.load(await renderMecanicos(r))).getPageCount()>0);
    assert.equal(reporteMecanicos.parse((await consultar("ruc")).rows[0].r).ventas,0);
    await como("vendedor");
    await assert.rejects(consultar(),/Acceso denegado/);
  }finally{await db.close();}
});

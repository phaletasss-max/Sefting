import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { baseKardex, usuarios, uuid } from "./kardex-fixture.ts";
import { periodoActualLima } from "../src/lib/sistema/regimen.ts";
import { reporteVentas, hojasReporteVentas, avisosReporte } from "../src/lib/sistema/reportes-ventas.ts";
import { renderReporteVentas } from "../src/lib/sistema/reportes-ventas-pdf.ts";

test("PT-13.3: ventas vigentes por cliente y servicio con filtro fiscal y exportación", async () => {
  const { db, usar } = await baseKardex();
  const fiscal = uuid(0x1331), interna = uuid(0x1332), anulada = uuid(0x1333);
  const periodo = periodoActualLima();
  const consultar = (vista: string) => db.query<{ r: unknown }>(
    "select public.reportes_ventas_gerencia($1,$2) r", [vista, periodo],
  );
  try {
    await db.exec(`
      insert into public.ventas_taller(id,cliente,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        ('${fiscal}','Cliente de prueba',100,18,now(),'${usuarios.admin}','{}'),
        ('${interna}','Cliente de prueba',50,9,now(),'${usuarios.admin}','{}'),
        ('${anulada}','Cliente anulado',10,1.8,now(),'${usuarios.admin}','{}');
      update public.ventas_taller set anulada=now(), anulada_por='${usuarios.admin}', motivo_anulacion='Prueba' where id='${anulada}';
      insert into public.ventas_taller_items(venta_id,orden,tipo,descripcion,cantidad,precio_unitario) values
        ('${fiscal}',1,'servicio','Diagnóstico',1,100),
        ('${interna}',1,'servicio','Diagnóstico',1,49),
        ('${anulada}',1,'servicio','Diagnóstico',1,10);
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('produccion','F001',2);
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por)
      values ('${fiscal}','produccion','factura','F001',1,'aceptado','Cliente SAC','20600000005','Av. Uno',current_date,'${usuarios.admin}');
    `);
    for (const rol of ["vendedor","caja","mecanico"] as const) {
      await usar(rol);
      await assert.rejects(consultar("demo"), /Acceso denegado/);
    }
    await usar("admin");
    await assert.rejects(consultar("otra"), /periodo válido/);
    const demo = reporteVentas.parse((await consultar("demo")).rows[0].r);
    assert.equal(demo.ventas,2);
    assert.equal(demo.total,177);
    assert.equal(demo.clientes.length,2); // dos ventas sin cliente vinculado, no fusionar nombres
    assert.equal(demo.articulos[0].base,149);
    assert.equal(demo.articulos[0].ventas,2);
    assert.equal(demo.ventas_con_diferencia,1);
    assert.ok(avisosReporte(demo).some(a => a.includes("diferencias")));
    assert.equal(hojasReporteVentas(demo).length,3);
    assert.ok((await PDFDocument.load(await renderReporteVentas(demo))).getPageCount()>0);
    const ruc = reporteVentas.parse((await consultar("ruc")).rows[0].r);
    assert.equal(ruc.ventas,1);
    assert.equal(ruc.total,118);
    assert.equal(ruc.ventas_con_diferencia,0);
  } finally {
    await db.close();
  }
});

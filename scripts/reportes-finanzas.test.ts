import assert from "node:assert/strict";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";
import { reporteCxp, reporteCxpCuadra, hojasCxp, renderCxp, renderCxc } from "../src/lib/sistema/reportes-finanzas.ts";
import { respuestaCxc } from "../src/lib/sistema/cxc.ts";

test("PT-13.3: CxP consolida compras y cuentas manuales sin duplicar saldos", async () => {
  const { db, usar } = await baseKardex();
  const manual = uuid(0x1371), anulada = uuid(0x1372);
  const consultar = (estado: string) => db.query<{ r: unknown }>("select public.reporte_cxp_erp($1) r",[estado]);
  try {
    await db.exec("insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('FIN-1','Filtro de prueba','Prueba','Prueba','','UND','almacenable',true,10,20)");
    await usar("admin");
    await comprar(db,uuid(0x1373),[{producto:"FIN-1",almacen:"principal",cantidad:"2",costo:"10"}]);
    for (const id of [manual,anulada])
      await db.query("select public.registrar_cxp_manual($1,null,'Acreedor ficticio','Alquiler',null,(now() at time zone 'America/Lima')::date-2,(now() at time zone 'America/Lima')::date-1,100)",[id]);
    await db.query("select public.anular_cxp_manual($1,'Registro duplicado')",[anulada]);
    await usar("caja");
    await db.query("select public.pagar_cxp_manual($1,$2,30,'transferencia',null)",[uuid(0x1374),manual]);
    const r = reporteCxp.parse((await consultar("pendientes")).rows[0].r);
    assert.equal(r.cantidad,2);
    assert.equal(r.saldo_total,90);
    assert.equal(r.saldo_manual,70);
    assert.equal(r.saldo_compras,20);
    assert.equal(r.saldo_vencido,70);
    assert.equal(reporteCxpCuadra(r),true);
    assert.equal(hojasCxp(r).length,2);
    assert.ok((await PDFDocument.load(await renderCxp(r))).getPageCount()>0);
    const todas = reporteCxp.parse((await consultar("todas")).rows[0].r);
    assert.equal(todas.cantidad,3);
    assert.equal(todas.saldo_total,90);
    await assert.rejects(consultar("otro"),/Estado inválido/);
    for (const rol of ["vendedor","mecanico"] as const) {
      await usar(rol);
      await assert.rejects(consultar("pendientes"),/Acceso denegado/);
    }
    await usar("admin");
    const cxc = respuestaCxc.parse((await db.query<{ r: unknown }>("select public.cuentas_por_cobrar_erp('demo',null,'',null,1,0) r")).rows[0].r);
    assert.ok((await PDFDocument.load(await renderCxc(cxc))).getPageCount()>0);
  } finally {
    await db.close();
  }
});

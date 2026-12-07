import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,comprar,uuid} from "./kardex-fixture.ts";

test("PT-08.3: devolución idempotente, kardex 06 y crédito al proveedor sin alterar pagos",async()=>{
  const {db,usar}=await baseKardex();
  const compra=uuid(0x8301),segunda=uuid(0x8302),dev1=uuid(0x8303),dev2=uuid(0x8304);
  try{
    await db.exec("insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('DEV-1','Filtro de prueba','Prueba','Prueba','','UND','almacenable',true,10,20)");
    await usar("admin");
    await comprar(db,compra,[{producto:"DEV-1",almacen:"principal",cantidad:"5",costo:"10"}]);
    await comprar(db,segunda,[{producto:"DEV-1",almacen:"principal",cantidad:"5",costo:"20"}]);
    const linea=(await db.query<{id:string}>("select id from public.lineas_compra_erp where compra_id=$1",[compra])).rows[0].id;
    const devolver=(id:string,cantidad:string,ref="NC-001")=>db.query("select public.devolver_compra_erp($1,$2,$3,$4,'Devolución confirmada')",[id,compra,JSON.stringify([{linea,cantidad}]),ref]);
    await usar("caja");
    await db.query("select public.pagar_compra_erp($1,$2,40,'transferencia',null)",[uuid(0x8305),compra]);
    await assert.rejects(devolver(dev1,"2"),/Acceso denegado/);
    await usar("admin");
    await devolver(dev1,"2");
    await devolver(dev1,"2");
    await assert.rejects(devolver(dev1,"1"),/otra devolución/);
    await assert.rejects(devolver(dev2,"4","NC-002"),/supera lo que queda/);
    const r=(await db.query<{saldo:number;saldo_favor:number;credito_devoluciones:number}>("select saldo,saldo_favor,credito_devoluciones from public.resumen_cxp_erp where id=$1",[compra])).rows[0];
    assert.equal(Number(r.saldo),0);
    assert.equal(Number(r.saldo_favor),10);
    assert.equal(Number(r.credito_devoluciones),20);
    const m=(await db.query<{cantidad:number;valor:number}>("select cantidad,valor from public.saldos_stock_erp where producto_id='DEV-1' and almacen='principal'")).rows[0];
    assert.equal(Number(m.cantidad),8);
    assert.equal(Number(m.valor),120);
    const detalle=(await db.query<{r:{credito:number;valor_kardex:number;diferencia:number}[]}>("select public.detalle_devoluciones_compra_erp($1) r",[compra])).rows[0].r;
    assert.equal(detalle[0].credito,20);
    assert.equal(detalle[0].valor_kardex,30);
    assert.equal(detalle[0].diferencia,-10);
    const opciones=(await db.query<{r:{maximo:number;devuelta:number}[]}>("select public.lineas_devolucion_compra_erp($1) r",[compra])).rows[0].r;
    assert.equal(opciones[0].maximo,3);
    assert.equal(opciones[0].devuelta,2);
    await db.exec("reset role");
    const mov=(await db.query<{tipo_sunat:string;variacion:number}>("select tipo_sunat,variacion from public.movimientos_stock_erp where referencia=$1",[dev1])).rows;
    assert.equal(mov.length,1);
    assert.equal(mov[0].tipo_sunat,"06");
    assert.equal(Number(mov[0].variacion),-2);
    await usar("caja");
    await assert.rejects(db.query("select public.pagar_compra_erp($1,$2,1,'transferencia',null)",[uuid(0x8306),compra]),/excede el saldo/);
    await assert.rejects(db.query("select public.detalle_devoluciones_compra_erp($1)",[compra]),/Acceso denegado/);
  }finally{await db.close();}
});

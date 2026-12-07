import assert from "node:assert/strict";
import { test } from "node:test";
import { calcularDevolucionParcial } from "../src/lib/sistema/devolucion-parcial-venta.ts";

const venta="00000000-0000-4000-8000-000000000901";
const linea="00000000-0000-4000-8000-000000000902";
const original={
  id:venta,base:3000,igv:540,cobrado:3540,reembolsado:0,anulada:false,
  lineas:[{id:linea,venta_id:venta,tipo:"repuesto",cantidad:3000,base:3000,igv:540,devuelta:0,base_devuelta:0,igv_devuelto:0}],
};
const pedido=[{linea_id:linea,cantidad:1000,devolver_stock:true}];

test("devuelve una de tres unidades y calcula un reembolso, sin alterar originales",()=>{
  const r=calcularDevolucionParcial(original,pedido);
  assert.ok(r.ok);
  assert.equal(r.total,1180);
  assert.equal(r.reembolso,1180);
  assert.equal(r.reduccionDeuda,0);
  assert.equal(r.netoNuevo,2360);
  assert.equal(r.partidas[0].cantidad_restante,2000);
  assert.equal(original.lineas[0].devuelta,0);
});

test("primero reduce deuda y solo reembolsa el exceso cobrado",()=>{
  for(const [cobrado,deuda,reembolso,saldo] of [[0,1180,0,2360],[3000,540,640,0],[2360,1180,0,0]]){
    const r=calcularDevolucionParcial({...original,cobrado},pedido);
    assert.ok(r.ok);
    assert.equal(r.reduccionDeuda,deuda);
    assert.equal(r.reembolso,reembolso);
    assert.equal(r.saldoNuevo,saldo);
    assert.equal(r.reduccionDeuda+r.reembolso,r.total);
  }
});

test("redondeo acumulado reconcilia todos los céntimos incluso con fracciones",()=>{
  const l={...original.lineas[0],base:100,igv:19};
  let v={...original,base:100,igv:19,cobrado:119,lineas:[l]};
  const totales=[];
  for(let n=0;n<3;n++){
    const r=calcularDevolucionParcial(v,pedido);
    assert.ok(r.ok);
    totales.push(r.total);
    v={...v,reembolsado:v.reembolsado+r.reembolso,lineas:[{...v.lineas[0],devuelta:v.lineas[0].devuelta+1000,base_devuelta:v.lineas[0].base_devuelta+r.base,igv_devuelto:v.lineas[0].igv_devuelto+r.igv}]};
  }
  assert.equal(totales.reduce((a,b)=>a+b,0),119);
  assert.equal(v.reembolsado,119);
  assert.equal(calcularDevolucionParcial(v,pedido).ok,false);
});

test("rechaza cabeceras sin desglose, duplicados, ajenas y devoluciones excesivas",()=>{
  assert.equal(calcularDevolucionParcial({...original,igv:541},pedido).ok,false);
  assert.equal(calcularDevolucionParcial(original,[...pedido,...pedido]).ok,false);
  assert.equal(calcularDevolucionParcial(original,[{...pedido[0],cantidad:3001}]).ok,false);
  assert.equal(calcularDevolucionParcial({...original,anulada:true},pedido).ok,false);
  assert.equal(calcularDevolucionParcial({...original,lineas:[{...original.lineas[0],tipo:"servicio"}]},pedido).ok,false);
  assert.equal(calcularDevolucionParcial({...original,lineas:[{...original.lineas[0],devuelta:1000}]},pedido).ok,false);
  assert.equal(calcularDevolucionParcial({...original,cobrado:3541},pedido).ok,false);
  assert.equal(calcularDevolucionParcial(original,[{...pedido[0],linea_id:venta}]).ok,false);
});

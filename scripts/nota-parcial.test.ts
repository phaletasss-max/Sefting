import assert from "node:assert/strict";
import {test} from "node:test";
import {prepararPayloadNcParcial} from "../src/lib/sistema/cpe/nota-parcial.ts";
import type {Venta} from "../src/lib/sistema/documentos-venta/modelo.ts";
const id="00000000-0000-4000-8000-000000009001";
const venta:Venta={referencia:"NV-1",fecha:null,numeracion:"F001-1",estado:"interno",emisor:{nombre:"Prueba",ruc:"20123456789",direccion:"Prueba",anexo:null},cliente:{nombre:"Cliente"},lineas:[{descripcion:"Filtro",cantidad:3,unidad:"NIU",afectacion:"10",subtotal:3000,igv:540,descuento:0}],pago:{forma:"contado",saldo:0,adelanto:null,cuotas:[]},totales:{subtotal:3000,igv:540,total:3540}};
const nota={id,tipo:"nota_credito" as const,serie:"FC01",numero:1,fecha_emision:"2026-12-07"};
const original={...nota,id:"00000000-0000-4000-8000-000000009002",tipo:"factura" as const,serie:"F001"};
const ajuste={base:1000,igv:180,total:1180,partidas:[{linea_id:id,cantidad:1000,base:1000,igv:180,total:1180}]};
test("borrador offline NC parcial conserva documento afectado y no envía",()=>{
 const p=prepararPayloadNcParcial(nota,original,"Devolución de una unidad",venta,[id],ajuste,[]);
 assert.equal(p.total,"11.80");
 assert.equal(p.tipo_de_nota_de_credito,7);
 assert.equal(p.enviar_automaticamente_a_la_sunat,false);
 assert.equal(p.documento_que_se_modifica_serie,"F001");
 assert.equal(venta.totales.total,3540);
 assert.throws(()=>prepararPayloadNcParcial(nota,original,"Devolución",venta,[id],{...ajuste,total:3540},[]));
 assert.throws(()=>prepararPayloadNcParcial(nota,original,"Devolución",venta,[id],{...ajuste,base:1100,total:1280,partidas:[{...ajuste.partidas[0],base:1100,total:1280}]},[]));
});

test("NC sucesiva usa diferencia de redondeo acumulado y rechaza duplicados", () => {
  const originalConCentimos: Venta = {
    ...venta,
    lineas: [{ ...venta.lineas[0], subtotal: 1000, igv: 180 }],
    totales: { subtotal: 1000, igv: 180, total: 1180 },
  };
  const anterior = { linea_id: id, cantidad: 1000, base: 333, igv: 60, total: 393 };
  const segunda = { linea_id: id, cantidad: 1000, base: 334, igv: 60, total: 394 };
  const datos = { base: 334, igv: 60, total: 394, partidas: [segunda] };
  const p = prepararPayloadNcParcial(nota, original, "Devolución sucesiva", originalConCentimos, [id], datos, [anterior]);
  assert.equal(p.total, "3.94");
  assert.equal(p.enviar_automaticamente_a_la_sunat, false);
  const aislada = { base: 333, igv: 60, total: 393, partidas: [anterior] };
  assert.throws(() => prepararPayloadNcParcial(nota, original, "Devolución sucesiva", originalConCentimos, [id], aislada, [anterior]), /acumulado/);
  assert.throws(() => prepararPayloadNcParcial(nota, original, "Devolución sucesiva", originalConCentimos, [id], datos, [anterior, anterior]), /historial/);
  assert.throws(() => prepararPayloadNcParcial(nota, original, "Devolución sucesiva", originalConCentimos, [id], datos, [{ ...anterior, base: 334, total: 394 }]), /historial/);
  const dosAnteriores = { ...anterior, cantidad: 2000, base: 667, igv: 120, total: 787 };
  assert.throws(() => prepararPayloadNcParcial(nota, original, "Devolución sucesiva", originalConCentimos, [id], aislada, [dosAnteriores]), /parcial/);
});

test("NC offline rechaza documento ajeno, fechas inválidas, cabecera inconsistente y ausencia de historial explícito", () => {
  const crear = (v: Venta, n = nota, h: unknown = []) =>
    prepararPayloadNcParcial(n, original, "Devolución válida", v, [id], ajuste, h);
  assert.throws(() => crear({ ...venta, numeracion: "F001-2" }), /no corresponde/);
  assert.throws(() => crear(venta, { ...nota, fecha_emision: "2026-02-30" }), /inválidos/);
  assert.throws(() => crear(venta, { ...nota, numero: 0 }), /inválidos/);
  assert.throws(() => crear({ ...venta, totales: { ...venta.totales, igv: 541 } }), /no concilia/);
  assert.throws(() => crear(venta, nota, null), /inválidos/);
  assert.throws(() => crear({ ...venta, lineas: [{ ...venta.lineas[0], cantidad: 3.0001 }] }), /Cantidad original/);
});

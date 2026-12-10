import assert from "node:assert/strict";
import {test} from "node:test";
import {resumenAlertasFiscales} from "../src/lib/sistema/cpe/alertas.ts";
const fila={id:"00000000-0000-4000-8000-000000000001",venta_id:"00000000-0000-4000-8000-000000000002",serie:"F001",numero:1,estado:"rechazado",ambiente:"produccion",actualizada:"2026-12-10T15:00:00Z"};
test("alertas fiscales conservan ambiente, tipo y orden; no confunden errores con cola vacía",()=>{
 const r=resumenAlertasFiscales([fila],[{...fila,serie:"FC01",estado:"incierto",ambiente:"pruebas",actualizada:"2026-12-10T16:00:00Z"}]);
 assert.deepEqual(r?.map(x=>[x.tipo,x.ambiente,x.estado]),[["Nota de crédito","pruebas","incierto"],["Comprobante","produccion","rechazado"]]);
 assert.deepEqual(resumenAlertasFiscales([],[]),[]);
 assert.equal(resumenAlertasFiscales(null,[]),null);
 assert.equal(resumenAlertasFiscales([{...fila,estado:"aceptado"}],[]),null);
 assert.equal(resumenAlertasFiscales([{...fila,actualizada:"invalida"}],[]),null);
});

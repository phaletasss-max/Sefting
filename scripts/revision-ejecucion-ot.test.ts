import assert from "node:assert/strict";
import {test} from "node:test";
import {prepararTaller} from "./taller-fixture.ts";
import {uuid} from "./kardex-fixture.ts";
import {alcanceConsolidado} from "../src/lib/sistema/adicional-ot.ts";
import {historialRevision,decisionesRevision} from "../src/lib/sistema/revision-ejecucion.ts";
import {actaDesdeFormulario,puntosRevision} from "../src/lib/sistema/actas.ts";
import {detalleEntrega,referenciasEntrega} from "../src/lib/sistema/detalle-entrega.ts";
test("revisión por línea conserva decisiones sin generar venta; rechaza roles, cambios y duplicados",async()=>{
 const {db,ids,como,uno,ingresar,orden,avanzar,aprobarCalidad}=await prepararTaller();
 const q=uuid(0xb901),r=uuid(0xb902);
 const servicio={producto_id:null,tipo:null,descripcion:"Servicio realizado",unidad:"SERV",cantidad:"1",precio:"118.00",descuento:"0",afectacion:"gravado"};
 try{
  const visita=await ingresar(),ot=await orden(visita);
  await como("vendedor");
  await db.query("select public.crear_cotizacion($1,$2,null,null,7,'','',$3::jsonb)",[q,visita,JSON.stringify([servicio,{...servicio,descripcion:"Servicio diferido",precio:"59.00"}])]);
  await db.query("select public.enviar_cotizacion($1)",[q]);await db.query("select public.aprobar_cotizacion($1,'Cliente ficticio','firma')",[q]);
  await avanzar(visita,"en_proceso",{operador_id:ids.mecanico,instrucciones:"Prueba de trabajo",garantia_dias:30});
  await como("admin");await db.query("select public.cambiar_estado_ot($1,'control_calidad',null)",[ot]);await aprobarCalidad(visita);
  const a=alcanceConsolidado.parse(await uno("select public.alcance_consolidado_ot_erp($1) r",[ot]));
  const d=[{clave:a.lineas[0].clave,estado:"realizada"},{clave:a.lineas[1].clave,estado:"diferida",motivo:"Cliente pospone"}];
  const guardar=(id:string,decisiones:unknown=d,alcance:unknown=a)=>uno<string>("select public.registrar_revision_ejecucion_ot_erp($1,$2,$3,$4) r",[id,ot,JSON.stringify(alcance),JSON.stringify(decisiones)]);
  await assert.rejects(guardar(r),/Acceso denegado/);
  await como("admin");
  await assert.rejects(guardar(r,d.slice(0,1)),/exactamente/);
  await assert.rejects(guardar(r,d,{...a,revision:a.revision+1}),/alcance cambió/);
  assert.equal(await guardar(r),r);assert.equal(await guardar(r),r);
  await assert.rejects(guardar(r,d.map(x=>({...x,estado:"realizada",motivo:""}))),/Solicitud ya utilizada/);
  const h=historialRevision.parse(await uno("select public.historial_revision_ejecucion_ot_erp($1) r",[ot]));
  assert.equal(h.cantidad,1);assert.equal(h.revisiones[0].total,118);assert.equal(h.revisiones[0].vigente,true);
  assert.ok(h.revisiones[0].lineas.some(x=>x.motivo==="Cliente pospone"));
  assert.equal(await uno("select count(*)::int r from public.ventas_taller where visita_id=$1",[visita]),0);
  // La ruta antigua no puede cobrar trabajos diferidos.
  await assert.rejects(db.query("select public.convertir_cotizacion($1)",[q]),/requiere cierre por líneas/);
  await como("vendedor");
  await assert.rejects(db.query("select public.convertir_cotizacion($1)",[q]),/requiere cierre por líneas/);
  await como("admin");
  const cierre=uuid(0xb903);
  const cerrar=(decisiones:unknown)=>uno<string>("select public.convertir_adicionales_ot_erp($1,$2,$3) r",[cierre,ot,JSON.stringify(decisiones)]);
  await assert.rejects(cerrar(d),/deshabilitada/);
  await db.exec("reset role; update privado.control_adicionales_ot set habilitado=true");
  await como("admin");
  await assert.rejects(cerrar(d),/última revisión/);
  const actual=alcanceConsolidado.parse(await uno("select public.alcance_consolidado_ot_erp($1) r",[ot]));
  await guardar(uuid(0xb904),d,actual);
  await assert.rejects(cerrar(d.map(x=>({...x,estado:"realizada",motivo:""}))),/última revisión/);
  const venta=await cerrar(d);
  assert.equal(await cerrar(d),venta);
  assert.deepEqual(await uno("select jsonb_build_object('total',total,'igv',igv) r from public.ventas_taller where id=$1",[venta]),{total:118,igv:18});
  assert.equal(await uno("select count(*)::int r from public.ventas_taller_items where venta_id=$1",[venta]),1);
  assert.equal(await uno("select public.convertir_cotizacion($1) r",[q]),venta);
  // Integración de cierre, caja y acta: el diferimiento no se imprime como ejecutado.
  const salida=actaDesdeFormulario({
    ...Object.fromEntries(puntosRevision.map(([clave])=>[`revision_${clave}`,"bien"])),
    combustible:"1/2",firmante_nombre:"Cliente ficticio",firmante_calidad:"propietario",conforme:"si",llaves:"1"
  },"salida");
  assert.ok(salida.ok);
  await como("vendedor");
  await assert.rejects(avanzar(visita,"entregado",{kilometraje:1001,...salida.datos}),/Falta cobrar/);
  await como("caja");
  await db.query("select public.registrar_cobro_taller($1,$2,118,'efectivo',null)",[uuid(0xb905),venta]);
  await como("vendedor");
  await avanzar(visita,"entregado",{kilometraje:1001,...salida.datos});
  const copia=detalleEntrega.parse(await uno("select public.detalle_entrega_acta_erp($1) r",[visita]));
  assert.equal(copia.venta,venta);
  assert.deepEqual(referenciasEntrega(copia).lineas,[{cantidad:1,unidad:"SERV",descripcion:"Servicio realizado"}]);
  await como("mecanico");await assert.rejects(db.query("select public.detalle_entrega_acta_erp($1)",[visita]),/Acceso denegado/);
  await assert.rejects(db.query("select public.historial_revision_ejecucion_ot_erp($1)",[ot]),/Acceso denegado/);
  await db.exec("reset role");await assert.rejects(db.query("delete from privado.revisiones_ejecucion_ot where id=$1",[r]),/inmutable/);
 }finally{await db.close();}
});
test("revisión exige motivos y claves únicas",()=>{
 const x={clave:"abc",estado:"diferida",motivo:"Cliente pospone"};
 assert.ok(decisionesRevision.safeParse([x]).success);
 assert.equal(decisionesRevision.safeParse([{...x,motivo:""}]).success,false);
 assert.equal(decisionesRevision.safeParse([x,x]).success,false);
});

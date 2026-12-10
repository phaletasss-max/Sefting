import assert from "node:assert/strict";
import {test} from "node:test";
import {guias} from "../src/lib/sistema/guia-rol.ts";
import {roles} from "../src/lib/sistema/schema.ts";
import {rutaPermitidaAlmacen} from "../src/lib/sistema/menu.ts";
test("guía PT-18.5: cada rol tiene pasos verificables y enlaces permitidos",()=>{
 assert.deepEqual(Object.keys(guias).sort(),[...roles].sort());
 for(const rol of roles){
  const guia=guias[rol];
  assert.ok(guia.pasos.length>=3);
  assert.equal(new Set(guia.pasos.map(p=>p.titulo)).size,guia.pasos.length);
  for(const p of guia.pasos){
   assert.ok(p.detalle&&p.comprobar);
   assert.ok(p.href.startsWith("/sistema/"));
   if(rol==="mecanico")assert.equal(p.href,"/sistema/taller");
   if(rol==="almacen")assert.ok(rutaPermitidaAlmacen(p.href.split("#")[0]));
   if(rol==="caja")assert.ok(["/sistema/caja","/sistema/ventas","/sistema/facturacion"].includes(p.href));
  }
 }
 assert.match(guias.caja.pasos.find(p=>p.titulo==="Documentos")!.detalle,/administración/);
 assert.match(guias.vendedor.pasos[0].detalle,/pendiente/);
});

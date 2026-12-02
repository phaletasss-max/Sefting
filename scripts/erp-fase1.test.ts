import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {test} from "node:test";
import {PGlite} from "@electric-sql/pglite";
import {createAuthFixture} from "./sistema-auth-fixture.ts";
import {importFixture,productoFixture} from "./erp-fixture.ts";
const ids={admin:"00000000-0000-4000-8000-000000000031",vendedor:"00000000-0000-4000-8000-000000000032",mecanico:"00000000-0000-4000-8000-000000000033",caja:"00000000-0000-4000-8000-000000000034"};
async function migrations(db:PGlite,phase:"legacy"|"phase1"){
 for(const f of (await readdir("supabase/migrations")).filter(x=>x.endsWith(".sql")&&x<"20261202060000").sort()){
  if(f.startsWith("202612020500")!==(phase==="phase1"))continue;
  await db.exec(await readFile("supabase/migrations/"+f,"utf8"));
 }
}
async function setup(db:PGlite){
 await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
 await createAuthFixture(db);
 await migrations(db,"legacy");
 for(const [rol,id] of Object.entries(ids)){
  await db.query("insert into auth.users(id) values($1)",[id]);
  await db.query("insert into public.perfiles(id,nombre,rol,debe_cambiar_password,max_descuento) values($1,'Prueba ficticia',$2,false,20)",[id,rol]);
 }
}
async function role(db:PGlite,name:keyof typeof ids){
 await db.exec("reset role; set role authenticated");
 await db.query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",[ids[name],JSON.stringify({aal:name==="admin"?"aal2":"aal1"})]);
}
async function rpc(db:PGlite,name:string,p:object){
 return (await db.query<{id:string}>(`select public.${name}($1::jsonb) as id`,[JSON.stringify(p)])).rows[0].id;
}
async function visit(db:PGlite,plate:string){
 const vehicle=await rpc(db,"registrar_vehiculo",{cliente_id:"",nombre:"Cliente ficticio",placa:plate,marca:"Prueba",modelo:"Prueba",kilometraje:0});
 return rpc(db,"ingresar_visita",{vehiculo_id:vehicle,kilometraje:1,combustible:"1/2"});
}
async function count(db:PGlite,table:string){
 return (await db.query<{n:number}>(`select count(*)::int as n from public.${table}`)).rows[0].n;
}
test("migraciones aditivas: conteos, preservación del histórico y reversión antes de escrituras",async()=>{
 const db=await PGlite.create();
 try{
  await setup(db);
  await db.exec("set role service_role");
  await db.query("select public.importar_catalogo_legacy($1::jsonb)",[JSON.stringify(importFixture)]);
  await role(db,"admin");
  const v=await visit(db,"ZZZ001");
  await rpc(db,"avanzar_visita",{id:v,estado:"cotizado",descripcion:"Servicio anterior",subtotal:100});
  await rpc(db,"avanzar_visita",{id:v,estado:"aprobado"});
  await rpc(db,"avanzar_visita",{id:v,estado:"en_proceso",operador_id:ids.mecanico,instrucciones:"Prueba",garantia_dias:30});
  await db.exec("reset role; select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claims','{}',false)");
  const tables=["productos","existencias","clientes","vehiculos","visitas","actas","cotizaciones","ordenes_trabajo"];
  const before=await Promise.all(tables.map(t=>count(db,t)));
  await migrations(db,"phase1");
  assert.deepEqual(await Promise.all(tables.map(t=>count(db,t))),before);
  assert.equal(await count(db,"producto_costos"),before[0]);
  assert.equal(await count(db,"movimientos_kardex"),before[1]);
  assert.equal(await count(db,"cotizacion_historial"),before[6]);
  assert.deepEqual((await db.query("select tasa_igv::text,igv::text,total::text,estado,heredada from public.cotizaciones")).rows,[{tasa_igv:"18.00",igv:"18.00",total:"118.00",estado:"aprobada",heredada:true}]);
  assert.equal((await db.query<{n:number}>("select count(*)::int as n from public.actas where orden_id is not null")).rows[0].n,1);
  assert.equal((await db.query<{n:number}>("select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='productos' and column_name='costo'")).rows[0].n,0);
  for(const f of (await readdir("supabase/rollback")).filter(x=>x.startsWith("202612020500")).sort().reverse())await db.exec(await readFile("supabase/rollback/"+f,"utf8"));
  assert.deepEqual(await Promise.all(tables.map(t=>count(db,t))),before);
  assert.deepEqual((await db.query("select costo::text from public.productos")).rows,[{costo:"12.0000"}]);
  assert.deepEqual((await db.query("select igv::text,total::text from public.cotizaciones")).rows,[{igv:"18.00",total:"118.00"}]);
 }finally{await db.close();}
});
test("costos privados, stock de apertura, descuentos, revisión e inmutabilidad",async()=>{
 const db=await PGlite.create();
 try{
  await setup(db);await migrations(db,"phase1");
  await db.exec("set role service_role");
  await db.query("select public.importar_catalogo_legacy($1::jsonb)",[JSON.stringify(importFixture)]);
  const changed={...importFixture,productos:[{...productoFixture,costo:99}],existencias:importFixture.existencias.map(e=>({...e,fisico:99}))};
  const result=await db.query<{r:{diferencias:unknown[]}}>("select public.importar_catalogo_legacy($1::jsonb) as r",[JSON.stringify(changed)]);
  assert.equal(result.rows[0].r.diferencias.length,2);
  await assert.rejects(db.query("update public.existencias set fisico=999"),/permission denied|movimientos autorizados/);
  await db.exec("reset role");
  const product=(await db.query<{id:string}>("select id from public.productos where legacy_id='p'")).rows[0].id;
  const balance=(await db.query<{id:string}>("select id from public.existencias where legacy_id='e1'")).rows[0].id;
  assert.equal(await count(db,"movimientos_kardex"),2);
  assert.deepEqual((await db.query("select sum(fisico)::text as saldo from public.existencias")).rows,[{saldo:"5"}]);
  await assert.rejects(db.query("update public.existencias set fisico=99"),/movimientos autorizados/);
  await role(db,"vendedor");
  assert.deepEqual((await db.query("select costo from public.producto_costos")).rows,[]);
  await assert.rejects(db.query("select * from public.productos"),/permission denied/);
  assert.ok(!Object.keys((await db.query("select * from public.detalle_catalogo_erp($1)",[product])).rows[0] as object).includes("costo"));
  await assert.rejects(db.query("select public.ajustar_stock_erp($1,1,'No autorizado')",[balance]),/no autorizada/);
  await role(db,"caja");
  assert.deepEqual((await db.query("select costo from public.producto_costos")).rows,[]);
  await role(db,"admin");
  assert.deepEqual((await db.query("select costo::text from public.producto_costos")).rows,[{costo:"12.0000"}]);
  await db.query("select public.guardar_configuracion_erp(18,10,15,false)");
  await db.query("select public.ajustar_stock_erp($1,1,'Ajuste autorizado')",[balance]);
  await assert.rejects(db.query("select public.ajustar_stock_erp($1,-10,'Salida excesiva')",[balance]),/Stock negativo/);
  const category=(await db.query<{id:string}>("select public.guardar_categoria_erp(null,'Mecánica',true) as id")).rows[0].id;
  const baseProduct={codigo:"SERV-1",nombre:"Servicio de prueba",categoria:"Mecánica",marca:"",descripcion:"",unidad:"UND",tipo:"servicio",precio:"50",costo:"10",activo:true,afecto_igv:true,controla_stock:false,stock_minimo:"0",publicar_web:false};
  const servicio=await rpc(db,"guardar_catalogo_erp",baseProduct);
  await rpc(db,"guardar_catalogo_erp",{...baseProduct,id:servicio,activo:false,publicar_web:true});
  assert.deepEqual((await db.query("select activo,publicar_web,controla_stock from public.detalle_catalogo_erp($1)",[servicio])).rows,[{activo:false,publicar_web:true,controla_stock:false}]);
  await assert.rejects(db.query("select public.eliminar_categoria_erp($1)",[category]),/Categoría con productos/);
  const temp=(await db.query<{id:string}>("select public.guardar_categoria_erp(null,'Temporal',true) as id")).rows[0].id;
  await db.query("select public.guardar_categoria_erp($1,'Temporal editada',false)",[temp]);
  await db.query("select public.eliminar_categoria_erp($1)",[temp]);
  await assert.rejects(rpc(db,"guardar_catalogo_erp",baseProduct),/duplicate key/);
  await assert.rejects(rpc(db,"guardar_catalogo_erp",{...baseProduct,codigo:"SERV-2",controla_stock:true}),/check constraint/);
  await db.query("select public.guardar_configuracion_erp(10,10,15,false,true)");
  const priceVisit=await visit(db,"ZZZ003");
  const priceDoc=await rpc(db,"guardar_cotizacion_erp",{visita_id:priceVisit,descripcion:"Precio con IGV",items:[{producto_id:product,cantidad:1,descuento_pct:0}]});
  assert.deepEqual((await db.query("select precio_incluye_igv,subtotal::text,igv::text,total::text from public.cotizaciones where id=$1",[priceDoc])).rows,[{precio_incluye_igv:true,subtotal:"45.45",igv:"4.55",total:"50.00"}]);
  await db.query("select public.guardar_configuracion_erp(18,10,15,false,false)");
  const v=await visit(db,"ZZZ002");
  await role(db,"vendedor");
  await assert.rejects(db.query("select public.guardar_categoria_erp(null,'No autorizado',true)"),/no autorizada/);
  assert.deepEqual((await db.query("select * from public.categorias_catalogo")).rows,[]);
  const quote=await rpc(db,"guardar_cotizacion_erp",{visita_id:v,descripcion:"Revisión de prueba",items:[{producto_id:product,cantidad:"2",descuento_pct:"15"}]});
  assert.deepEqual((await db.query("select requiere_admin,subtotal::text,igv::text,total::text from public.cotizaciones where id=$1",[quote])).rows,[{requiere_admin:true,subtotal:"85.00",igv:"15.30",total:"100.30"}]);
  await assert.rejects(db.query("select public.estado_cotizacion_erp($1,'enviar')",[quote]),/aprobación administrativa/);
  await assert.rejects(db.query("select public.estado_cotizacion_erp($1,'autorizar_descuento')",[quote]),/Transición inválida/);
  await role(db,"admin");
  await db.query("select public.estado_cotizacion_erp($1,'autorizar_descuento')",[quote]);
  await role(db,"vendedor");
  await db.query("select public.estado_cotizacion_erp($1,'enviar')",[quote]);
  await db.query("select public.estado_cotizacion_erp($1,'aprobar')",[quote]);
  await assert.rejects(rpc(db,"guardar_cotizacion_erp",{id:quote,visita_id:v,descripcion:"Cambio indebido",items:[{producto_id:product,cantidad:1,descuento_pct:0}]}),/Documento inmutable/);
  await db.exec("reset role");
  await assert.rejects(db.query("update public.cotizaciones set descripcion='Cambio' where id=$1",[quote]),/Documento inmutable/);
  await assert.rejects(db.query("update public.cotizacion_items set cantidad=3 where cotizacion_id=$1",[quote]),/Ítems inmutables/);
  await role(db,"vendedor");
  const review=await rpc(db,"guardar_cotizacion_erp",{visita_id:v,padre_id:quote,descripcion:"Nueva revisión",items:[{producto_id:product,cantidad:1,descuento_pct:0}]});
  assert.deepEqual((await db.query("select revision,cotizacion_padre_id from public.cotizaciones where id=$1",[review])).rows,[{revision:2,cotizacion_padre_id:quote}]);
  await db.query("select public.estado_cotizacion_erp($1,'enviar')",[review]);
  await db.query("select public.estado_cotizacion_erp($1,'aprobar')",[review]);
  await assert.rejects(db.query("select public.convertir_cotizacion_orden($1,$2,'Obsoleta',30)",[quote,ids.mecanico]),/Orden inválida/);
  const o1=(await db.query<{id:string}>("select public.convertir_cotizacion_orden($1,$2,'Trabajo ficticio',30) as id",[review,ids.mecanico])).rows[0].id;
  const o2=(await db.query<{id:string}>("select public.convertir_cotizacion_orden($1,$2,'Doble solicitud',30) as id",[review,ids.mecanico])).rows[0].id;
  assert.equal(o1,o2);
  await role(db,"admin");
  await assert.rejects(db.query("select public.iniciar_orden_erp($1)",[o1]),/Cierra el acta de ingreso/);
  await db.exec("reset role; select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claims','{}',false)");
  await db.query("insert into public.movimientos_kardex(existencia_id,producto_id,almacen_id,tipo,cantidad,saldo_antes,saldo_despues,motivo,orden_id) select e.id,p.id,a.id,'ajuste',0,e.fisico,e.fisico,'Fixture de referencia a orden',$1 from public.existencias e join public.productos p on p.legacy_id=e.producto_legacy_id join public.almacenes a on a.legacy_id=e.almacen_legacy_id where e.id=$2",[o1,balance]);
  await role(db,"admin");
  await assert.rejects(db.query("select public.cancelar_orden_erp($1,'Prueba de cancelación')",[o1]),/movimientos de stock/);
  await role(db,"mecanico");
  await assert.rejects(db.query("select public.cancelar_orden_erp($1,'No autorizado')",[o1]),/Autorización/);
  assert.deepEqual((await db.query("select * from public.cotizaciones")).rows,[]);
  assert.deepEqual((await db.query("select * from public.cotizacion_items")).rows,[]);
  assert.deepEqual((await db.query("select * from public.listar_catalogo_erp()")).rows,[]);
  assert.deepEqual((await db.query("select nombre,cantidad::text from public.materiales_orden where orden_id=$1",[o1])).rows,[{nombre:"Filtro",cantidad:"1.0000"}]);
  await assert.rejects(db.query("select precio_unitario from public.orden_trabajo_items"),/does not exist/);
  await db.exec("reset role");
  assert.equal(await count(db,"ordenes_trabajo"),1);
  assert.equal(await count(db,"movimientos_kardex"),4);
  assert.equal((await db.query<{n:number}>("select count(distinct correlativo)::int as n from public.cotizaciones")).rows[0].n,2);
  assert.equal((await db.query<{n:number}>("select count(*)::int as n from public.auditoria where tabla='movimientos_kardex' and actor_id=$1",[ids.admin])).rows[0].n,1);
  await assert.rejects(db.exec(await readFile("supabase/rollback/20261202050001_erp_apertura_stock.sql","utf8")),/Hay movimientos operativos/);
  await db.exec("rollback");
  assert.equal(await count(db,"movimientos_kardex"),4);
 }finally{await db.close();}
});

test("ninguna lectura activa usa la antigua columna productos.costo",async()=>{
 const db=await PGlite.create();
 try{
  await setup(db);await migrations(db,"phase1");
  assert.equal((await db.query<{n:number}>("select count(*)::int as n from information_schema.columns where table_schema='public' and table_name='productos' and column_name='costo'")).rows[0].n,0);
  const definitions=(await db.query<{def:string}>("select pg_get_functiondef(p.oid) as def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','privado') and p.prokind='f'")).rows;
  const views=(await db.query<{def:string}>("select definition as def from pg_views where schemaname in ('public','privado')")).rows;
  const forbidden=/\bproductos\s*\.\s*costo\b|\bselect\s+costo\s+from\s+public\.productos\b/i;
  for(const {def} of [...definitions,...views]){
   assert.ok(!forbidden.test(def),"Referencia activa a productos.costo");
   assert.ok(!(/\bpublic\.productos\s+p\b/i.test(def)&&/\bp\.costo\b/i.test(def)),"Referencia activa a p.costo");
  }
  async function scan(dir:string){
   for(const f of await readdir(dir,{withFileTypes:true})){
    const path=dir+"/"+f.name;
    if(f.isDirectory()){await scan(path);continue;}
    if(!/\.(tsx?|mjs)$/.test(path)||/\.test\./.test(path))continue;
    const source=await readFile(path,"utf8");
    assert.ok(!forbidden.test(source),path);
    assert.ok(!/\.from\(["']productos["']\)\s*\.select\(["'][^"']*\bcosto\b/i.test(source),path);
   }
  }
  await scan("src");await scan("scripts");
 }finally{await db.close();}
});

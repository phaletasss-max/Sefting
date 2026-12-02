// Named acceptance cases. Synthetic data in the same disposable stack only.
import assert from "node:assert/strict";
import {test} from "node:test";
import {execFileSync} from "node:child_process";
import {importFixture} from "./erp-fixture.ts";
export async function acceptance({admin,seller,cashier,mechanic,other,service,client,rpc,rest,ok,denied,product,png}){
 const a=admin.c,s=seller.c,m=mechanic.c,b=other.c;
 const local=process.env.ERP_TEST_SUPABASE_URL;
 assert.ok(local&&["localhost","127.0.0.1","[::1]"].includes(new URL(local).hostname)&&process.env.ERP_TEST_CONFIRM==="DISPOSABLE_LOCAL");
 const db=execFileSync("docker",["ps","--filter","name=^/supabase_db_","--format","{{.Names}}"],{encoding:"utf8"}).trim();
 assert.match(db,/^supabase_db_[A-Za-z0-9_-]+$/,"Exactly one disposable local database");
 const uuid=id=>{assert.match(id,/^[0-9a-f-]{36}$/i);return id;};
 function sql(query){return execFileSync("docker",["exec","-i",db,"psql","-X","-U","postgres","-d","postgres","-v","ON_ERROR_STOP=1","-At"],{input:query,encoding:"utf8"}).trim();}
 const explicit=(r,pattern)=>{assert.ok([400,401,403,409,422].includes(r.status),"Expected explicit rejection: "+JSON.stringify(r));if(pattern)assert.match(r.data?.message??"",pattern);};
 const rows=async(c,table,col,id)=>ok(await c.from(table).select("*").eq(col,id).order("id"),table);
 const header=async id=>ok(await a.from("cotizaciones").select("*").eq("id",id).single(),"quote snapshot");
 const line=(cantidad=1,descuento_pct=0)=>({producto_id:product.id,cantidad,descuento_pct});
 let seq=0;
 async function fixture(items=[line()],vigente_hasta){
  const plate="AC"+String(++seq).padStart(6,"0");
  const vehicle=await rpc(s,"registrar_vehiculo",{p:{cliente_id:"",nombre:"Aceptación ficticia",placa:plate,marca:"CI",modelo:"CI",kilometraje:1}});
  const visit=await rpc(s,"ingresar_visita",{p:{vehiculo_id:vehicle,kilometraje:2,combustible:"1/2"}});
  const doc=await rpc(s,"guardar_cotizacion_erp",{p:{visita_id:visit,descripcion:"Aceptación "+plate,items,...(vigente_hasta?{vigente_hasta}:{})}});
  return {doc,visit};
 }
 const action=(q,accion,c=s,motivo="Motivo ficticio")=>rpc(c,"estado_cotizacion_erp",{documento:q.doc,accion,motivo});
 const actionRest=(q,accion,c=s,motivo="Motivo ficticio")=>rest(c,"rpc/estado_cotizacion_erp","POST",{documento:q.doc,accion,motivo});
 async function approved(items){const q=await fixture(items);await action(q,"enviar");await action(q,"aprobar");return q;}
 const convert=(q,worker=mechanic,c=s)=>rpc(c,"convertir_cotizacion_orden",{documento:q.doc,mecanico:worker.id,instrucciones:"Trabajo sintético",garantia:30});
 const actFor=async q=>ok(await a.from("actas").select("id").eq("visita_id",q.visit).eq("tipo","ingreso").single(),"acta de ingreso").id;
 const bucket=c=>c.storage.from("actas-privadas");
 async function upload(act,kind="foto"){
  const object=await rpc(s,"reservar_evidencia_acta",{documento:act,p_clase:kind,p_mime:"image/png",p_bytes:png.length});
  ok(await bucket(s).upload(object,png,{contentType:"image/png",upsert:false}),"subir evidencia válida");
  await rpc(s,"confirmar_evidencia_acta",{ruta:object,exito:true});
  return object;
 }
 const config=(incluye_igv=false,descuento=10)=>rpc(a,"guardar_configuracion_erp",{igv:18,descuento,vigencia:15,negativo:false,incluye_igv,exigir_acta:true});
 await test("02-costos-denegados-por-api-real",async()=>{
  const real=await rest(a,"producto_costos?select=id,costo&id=eq."+product.id);
  assert.equal(real.status,200);assert.equal(Number(real.data[0].costo),12);
  for(const u of [seller,cashier,mechanic]){
   const r=await rest(u.c,"producto_costos?select=id,costo&id=eq."+product.id);
   assert.ok(r.status===403||r.status===200&&r.data.length===0);
   const raw=await rest(u.c,"productos?select=*");denied(raw);
   const audit=await rest(u.c,"auditoria?select=*&tabla=eq.producto_costos");denied(audit);
  }
  for(const u of [seller,cashier]){const r=await rest(u.c,"rpc/detalle_catalogo_erp","POST",{producto:product.id});assert.equal(r.status,200);assert.equal(r.data.length,1);assert.ok(!Object.hasOwn(r.data[0],"costo"));}
 });
 await test("04-bloquea-stock-negativo",async()=>{
  await config();const balances=await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),balance=balances[0];
  const before=await rows(a,"movimientos_kardex","existencia_id",balance.id);
  const args={existencia:balance.id,delta:-Number(balance.saldo)-1,razon:"Prueba negativa"};
  explicit(await rest(a,"rpc/ajustar_stock_erp","POST",args),/Stock negativo bloqueado/);
  explicit(await rest(s,"rpc/ajustar_stock_erp","POST",{...args,delta:1}),/no autorizada/);
  explicit(await rest(s,"existencias?id=eq."+balance.id,"PATCH",{fisico:100}));
  assert.deepEqual(await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),balances);
  assert.deepEqual(await rows(a,"movimientos_kardex","existencia_id",balance.id),before);
  assert.throws(()=>sql("update public.existencias set fisico=100 where id='"+uuid(balance.id)+"';"),/movimientos autorizados/);
  const movement=await rpc(a,"ajustar_stock_erp",{...args,delta:1,razon:"Ajuste válido 04"});
  const k=ok(await a.from("movimientos_kardex").select("*").eq("id",movement).single(),"movimiento");
  assert.equal(Number(k.saldo_antes),Number(balance.saldo));assert.equal(Number(k.saldo_despues),Number(balance.saldo)+1);assert.equal(k.actor_id,admin.id);
  const audit=ok(await a.from("auditoria").select("*").eq("registro_id",movement).eq("tabla","movimientos_kardex"),"auditoría");
  assert.ok(audit.some(x=>x.actor_id===admin.id&&x.despues?.motivo==="Ajuste válido 04"));
 });
 await test("05-reimportacion-sin-stock-duplicado",async()=>{
  const before=await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),k=await rows(a,"movimientos_kardex","producto_id",product.id);
  const result=await rpc(service,"importar_catalogo_legacy",{datos:{...importFixture,productos:importFixture.productos.map(x=>({...x,costo:999})),existencias:importFixture.existencias.map(x=>({...x,fisico:999}))}});
  assert.equal(result.apertura_previamente_cerrada,true);assert.equal(result.diferencias.length,2);
  assert.deepEqual(await rpc(a,"listar_saldos_erp",{termino:"Filtro"}),before);assert.deepEqual(await rows(a,"movimientos_kardex","producto_id",product.id),k);
  assert.equal(Number(ok(await a.from("producto_costos").select("costo").eq("id",product.id).single(),"costo").costo),12);
 });
 await test("06-calculo-igv-18-ambas-modalidades",async()=>{
  const items=[line(1.3333,7.5),line(.3333)];
  const money=q=>[q.subtotal,q.igv,q.total,q.descuento_total].map(Number);
  await config(false);const excluded=await fixture(items);
  assert.deepEqual(money(await header(excluded.doc)),[78.34,14.10,92.44,5]);
  await config(true);const included=await fixture(items);
  assert.deepEqual(money(await header(included.doc)),[66.39,11.95,78.34,5]);
  for(const [q,mode,expected] of [[excluded,false,[[61.67,11.10,72.77],[16.67,3,19.67]]],[included,true,[[52.26,9.41,61.67],[14.13,2.54,16.67]]]]){
   const doc=await header(q.doc);assert.equal(doc.precio_incluye_igv,mode);assert.equal(Number(doc.tasa_igv),18);
   const its=await rows(a,"cotizacion_items","cotizacion_id",q.doc);
   assert.deepEqual(its.sort((x,y)=>Number(y.cantidad)-Number(x.cantidad)).map(i=>[i.subtotal,i.igv,i.total].map(Number)),expected);
   assert.equal(Math.round(its.reduce((sum,i)=>sum+Number(i.total),0)*100),Math.round(Number(doc.total)*100));
  }
  await config(false);
 });
 await test("07-descuento-sobre-limite-exige-autorizacion",async()=>{
  await config(false,10);
  const q=await fixture([line(1,15)]);assert.equal((await header(q.doc)).requiere_admin,true);
  explicit(await actionRest(q,"enviar"),/aprobación administrativa/);
  explicit(await actionRest(q,"autorizar_descuento"),/Transición inválida/);
  assert.equal((await header(q.doc)).estado,"borrador");
  await action(q,"autorizar_descuento",a);
  assert.equal((await header(q.doc)).descuento_autorizado_por,admin.id);
  const audit=ok(await a.from("auditoria").select("*").eq("tabla","cotizaciones").eq("registro_id",q.doc),"auditoría descuento");
  assert.ok(audit.some(x=>x.actor_id===admin.id&&x.despues?.descuento_autorizado_por===admin.id));
  await action(q,"enviar");assert.equal((await header(q.doc)).estado,"enviada");
  await config(false,30);
  const individual=await fixture([line(1,21)]);explicit(await actionRest(individual,"enviar"),/aprobación administrativa/);
  const allowed=await fixture([line(1,20)]);await action(allowed,"enviar");
  await config();
 });
 await test("08-transiciones-y-vencimiento-por-consulta",async()=>{
  const states=["enviar","aprobar","rechazar","vencer","autorizar_descuento"];
  const reject=async(q,actions,c=s)=>{const before=await header(q.doc);for(const act of actions)explicit(await actionRest(q,act,c));assert.deepEqual(await header(q.doc),before);};
  const draft=await fixture();await reject(draft,["aprobar","rechazar","vencer","autorizar_descuento"]);
  explicit(await rest(a,"rpc/anular_cotizacion_erp","POST",{documento:draft.doc,motivo:"No permitido"}),/Transición inválida/);
  await action(draft,"autorizar_descuento",a);assert.equal((await header(draft.doc)).estado,"borrador");
  await action(draft,"enviar");await reject(draft,["enviar","vencer","autorizar_descuento"],a);
  explicit(await actionRest(draft,"rechazar",s,""),/Motivo requerido/);
  await action(draft,"aprobar");assert.equal((await header(draft.doc)).estado,"aprobada");await reject(draft,states,a);
  const rejected=await fixture();await action(rejected,"enviar");await action(rejected,"rechazar");assert.equal((await header(rejected.doc)).estado,"rechazada");await reject(rejected,states,a);
  explicit(await rest(a,"rpc/anular_cotizacion_erp","POST",{documento:rejected.doc,motivo:"No permitido"}),/Transición inválida/);
  const d=await fixture(),sent=await fixture(),manual=await fixture(),manualSent=await fixture();
  await action(sent,"enviar");await action(manualSent,"enviar");
  sql("update public.cotizaciones set vigente_hasta=(now() at time zone 'America/Lima')::date-1 where id in ('"+[d,sent,manual,manualSent].map(x=>uuid(x.doc)).join("','")+"');");
  await reject(d,["enviar","aprobar","rechazar","autorizar_descuento"],a);
  await reject(sent,["enviar","aprobar","rechazar","autorizar_descuento"],a);
  explicit(await rest(s,"rpc/guardar_cotizacion_erp","POST",{p:{id:d.doc,visita_id:d.visit,descripcion:"Intento renovar borrador vencido",items:[line()]}}),/Documento inmutable/);
  assert.equal(await rpc(cashier.c,"actualizar_vencimientos_erp",{p_documento:d.doc}),1);
  assert.equal(await rpc(s,"actualizar_vencimientos_erp",{p_visita:sent.visit}),1);
  assert.equal(await rpc(a,"actualizar_vencimientos_erp",{p_documento:d.doc}),0);
  for(const q of [d,sent]){
   assert.equal((await header(q.doc)).estado,"vencida");await reject(q,states,a);
   const history=await rows(a,"cotizacion_historial","cotizacion_id",q.doc);
   const events=history.filter(x=>x.estado_nuevo==="vencida");assert.equal(events.length,1);assert.equal(events[0].motivo,"Vigencia expirada (consulta)");
   explicit(await rest(a,"rpc/anular_cotizacion_erp","POST",{documento:q.doc,motivo:"No permitido"}),/Transición inválida/);
  }
  for(const q of [manual,manualSent]){await action(q,"vencer");assert.equal((await header(q.doc)).estado,"vencida");}
  explicit(await rest(m,"rpc/actualizar_vencimientos_erp","POST",{p_documento:d.doc}),/no autorizada/);
  const revision=await rpc(s,"guardar_cotizacion_erp",{p:{visita_id:d.visit,padre_id:d.doc,descripcion:"Revisión de vencida",items:[line()]}});
  const rev=await header(revision);assert.equal(rev.revision,2);assert.equal(rev.cotizacion_padre_id,d.doc);
  const annulSent=await fixture();await action(annulSent,"enviar");
  explicit(await rest(s,"rpc/anular_cotizacion_erp","POST",{documento:annulSent.doc,motivo:"No autorizado"}),/Autorización/);
  for(const q of [annulSent,draft]){
   const before=await header(q.doc);
   await rpc(a,"anular_cotizacion_erp",{documento:q.doc,motivo:"Anulación de prueba"});
   assert.deepEqual(await header(q.doc),before);
   assert.equal((await rows(a,"cotizacion_anulaciones","cotizacion_id",q.doc)).length,1);
   assert.equal((await rows(a,"cotizacion_historial","cotizacion_id",q.doc)).filter(x=>x.estado_nuevo==="anulada").length,1);
   await reject(q,states,a);explicit(await rest(a,"rpc/anular_cotizacion_erp","POST",{documento:q.doc,motivo:"Duplicada"}),/ya anulado/);
  }
 });
 await test("09-inmutabilidad-rest-y-sql",async()=>{
  const q=await approved([line(2),line(.5)]),before=await header(q.doc),items=await rows(a,"cotizacion_items","cotizacion_id",q.doc);
  for(const u of [seller,admin]){
   explicit(await rest(u.c,"rpc/guardar_cotizacion_erp","POST",{p:{id:q.doc,visita_id:q.visit,descripcion:"Intento editar",items:[line()]}}),/Documento inmutable/);
   explicit(await rest(u.c,"cotizaciones?id=eq."+q.doc,"PATCH",{descripcion:"Intento editar"}));
   explicit(await rest(u.c,"cotizacion_items?cotizacion_id=eq."+q.doc,"PATCH",{cantidad:999}));
   explicit(await rest(u.c,"cotizacion_items?cotizacion_id=eq."+q.doc,"DELETE"));
  }
  assert.throws(()=>sql("update public.cotizaciones set descripcion='Cambio directo' where id='"+uuid(q.doc)+"';"),/Documento inmutable/);
  assert.throws(()=>sql("update public.cotizacion_items set cantidad=99 where cotizacion_id='"+uuid(q.doc)+"';"),/Ítems inmutables/);
  assert.throws(()=>sql("delete from public.cotizacion_items where cotizacion_id='"+uuid(q.doc)+"';"),/Ítems inmutables/);
  assert.deepEqual(await header(q.doc),before);assert.deepEqual(await rows(a,"cotizacion_items","cotizacion_id",q.doc),items);
 });
 await test("10-correlativos-concurrentes-sin-duplicados",async()=>{
  const quotes=[];for(let i=0;i<8;i++)quotes.push(await fixture());
  const series=async()=>ok(await a.from("correlativos_internos").select("ultimo,prefijo,digitos").eq("tipo","cotizacion").single(),"serie");
  const before=await series();
  await Promise.all(quotes.map(q=>action(q,"enviar")));
  const after=await series();assert.equal(Number(after.ultimo)-Number(before.ultimo),8);
  const docs=await Promise.all(quotes.map(q=>header(q.doc)));
  const actual=docs.map(q=>q.correlativo).sort();
  const expected=Array.from({length:8},(_,i)=>before.prefijo+String(Number(before.ultimo)+i+1).padStart(before.digitos,"0"));
  assert.deepEqual(actual,expected);
  explicit(await rest(a,"rpc/configurar_correlativo_erp","POST",{p_tipo:"cotizacion",p_prefijo:"CAMBIO-",p_digitos:6}),/Serie en uso/);
 });
 await test("11-doble-conversion-real-sin-materiales-duplicados",async()=>{
  const q=await approved([line(2),line(.5)]);const [one,two]=await Promise.all([convert(q),convert(q,mechanic,a)]);
  assert.equal(one,two);
  const linked=await rows(a,"ordenes_trabajo","cotizacion_id",q.doc);assert.equal(linked.length,1);assert.equal(linked[0].id,one);
  const materials=await rows(a,"orden_trabajo_items","orden_id",one);assert.equal(materials.length,2);
  assert.deepEqual(materials.map(x=>Number(x.cantidad)).sort((x,y)=>x-y),[.5,2]);
  assert.ok(materials.every(x=>x.producto_id===product.id&&x.material&&!Object.hasOwn(x,"precio_unitario")));
 });
 await test("03-mecanicos-evidencias-propias-y-ajenas",async()=>{
  const q1=await approved(),q2=await approved();const o1=await convert(q1),o2=await convert(q2,other);
  const a1=await actFor(q1),a2=await actFor(q2),f1=await upload(a1),f2=await upload(a2);
  for(const [c,own,foreign,ownAct,foreignAct,ownOrder,foreignOrder] of [[m,f1,f2,a1,a2,o1,o2],[b,f2,f1,a2,a1,o2,o1]]){
   const ownMeta=await rest(c,"acta_evidencias?select=objeto&acta_id=eq."+ownAct);assert.equal(ownMeta.status,200);assert.deepEqual(ownMeta.data,[{objeto:own}]);
   denied(await rest(c,"acta_evidencias?select=*&acta_id=eq."+foreignAct));
   denied(await rest(c,"ordenes_trabajo?select=*&id=eq."+foreignOrder));
   const orders=await rest(c,"ordenes_trabajo?select=id&id=eq."+ownOrder);assert.deepEqual(orders.data,[{id:ownOrder}]);
   const ownUrl=ok(await bucket(c).createSignedUrl(own,300),"firma propia");assert.equal((await fetch(ownUrl.signedUrl)).status,200);
   assert.equal((await bucket(c).download(own)).error,null);
   assert.ok((await bucket(c).createSignedUrl(foreign,300)).error);assert.ok((await bucket(c).download(foreign)).error);
   const ownList=await rpc(c,"evidencias_orden_erp",{documento:ownOrder});assert.equal(ownList.length,1);assert.equal(ownList[0].objeto,own);
   assert.deepEqual(await rpc(c,"evidencias_orden_erp",{documento:foreignOrder}),[]);
   denied(await rest(c,"cotizaciones?select=*"));denied(await rest(c,"cotizacion_items?select=*"));denied(await rest(c,"orden_trabajo_items?select=precio_unitario"));
   denied(await rest(c,"rpc/listar_catalogo_erp","POST",{termino:"Filtro",clase:"",pagina:1}));
  }
 });
 await test("12-storage-limites-vencimiento-y-acta-cerrada",async()=>{
  const q=await approved(),order=await convert(q),act=await actFor(q);
  const meta=ok(await service.storage.getBucket("actas-privadas"),"bucket");assert.equal(meta.public,false);assert.equal(Number(meta.file_size_limit),3145728);assert.deepEqual([...meta.allowed_mime_types].sort(),["image/jpeg","image/png","image/webp"]);
  for(const invalid of [{p_mime:"text/html",p_bytes:100},{p_mime:"image/png",p_bytes:3145729}])explicit(await rest(s,"rpc/reservar_evidencia_acta","POST",{documento:act,p_clase:"foto",...invalid}),/Archivo inválido/);
  // Test the actual Storage API, not just the reservation RPC.
  for(const [body,contentType] of [[Buffer.alloc(3145729),"image/png"],[png,"text/html"]]){
   const reservation=await rpc(s,"reservar_evidencia_acta",{documento:act,p_clase:"foto",p_mime:"image/png",p_bytes:png.length});
   assert.ok((await bucket(s).upload(reservation,body,{contentType,upsert:false})).error);
   await rpc(s,"confirmar_evidencia_acta",{ruta:reservation,exito:false});
  }
  const photo=await upload(act),signature=await upload(act,"firma");
  const pending=[];
  for(let i=0;i<28;i++)pending.push(await rpc(s,"reservar_evidencia_acta",{documento:act,p_clase:"foto",p_mime:"image/png",p_bytes:png.length}));
  explicit(await rest(s,"rpc/reservar_evidencia_acta","POST",{documento:act,p_clase:"foto",p_mime:"image/png",p_bytes:png.length}),/Máximo de evidencias/);
  for(const ruta of pending)await rpc(s,"confirmar_evidencia_acta",{ruta,exito:false});
  for(const file of [photo,signature]){
   assert.ok((await bucket(client()).download(file)).error);
   const signed=ok(await bucket(s).createSignedUrl(file,300),"firma válida");assert.equal((await fetch(signed.signedUrl)).status,200);
  }
  const short=ok(await bucket(s).createSignedUrl(photo,1),"firma corta");await new Promise(resolve=>setTimeout(resolve,2200));assert.ok(!(await fetch(short.signedUrl)).ok);
  const payload={condicion:"Condición de aceptación",firmante:"Firma ficticia",conformidad:true,checklist:{carroceria:"conforme",interior:"conforme",accesorios:"no_aplica",documentacion:"conforme"}};
  explicit(await rest(m,"rpc/iniciar_orden_erp","POST",{documento:order}),/Cierra el acta/);
  await rpc(s,"guardar_acta_erp",{documento:act,p:payload});await rpc(s,"cerrar_acta_erp",{documento:act});
  const before=await rows(a,"actas","id",act);
  await rpc(m,"iniciar_orden_erp",{documento:order});
  explicit(await rest(s,"rpc/guardar_acta_erp","POST",{documento:act,p:{...payload,condicion:"Cambio"}}),/Acta no editable/);
  explicit(await rest(a,"actas?id=eq."+act,"PATCH",{condicion:"Cambio directo"}));
  assert.throws(()=>sql("update public.actas set condicion='Cambio directo' where id='"+uuid(act)+"';"),/Acta cerrada inmutable/);
  assert.deepEqual(await rows(a,"actas","id",act),before);
  assert.ok((await bucket(s).update(photo,png,{contentType:"image/png"})).error);
 });
 await test("01-catalogo-categorias-codigo-y-servicios",async()=>{
  const args={p_id:null,p_nombre:"Categoría aceptación",p_activo:true};
  explicit(await rest(s,"rpc/guardar_categoria_erp","POST",args),/no autorizada/);
  const cat=await rpc(a,"guardar_categoria_erp",args);
  await rpc(a,"guardar_categoria_erp",{...args,p_id:cat,p_nombre:"Categoría editada"});
  const p={codigo:"CI-SERV-01",nombre:"Servicio aceptación",categoria:"Categoría editada",marca:"",descripcion:"",unidad:"UND",tipo:"servicio",precio:50,costo:10,afecto_igv:true,controla_stock:false,stock_minimo:0,publicar_web:false,activo:true};
  const id=await rpc(a,"guardar_catalogo_erp",{p});
  explicit(await rest(a,"rpc/guardar_catalogo_erp","POST",{p}));
  explicit(await rest(a,"rpc/guardar_catalogo_erp","POST",{p:{...p,codigo:"CI-SERV-02",controla_stock:true}}));
  await rpc(a,"guardar_catalogo_erp",{p:{...p,id,publicar_web:true,activo:false}});
  const r=(await rpc(a,"detalle_catalogo_erp",{producto:id}))[0];assert.equal(r.activo,false);assert.equal(r.publicar_web,true);assert.equal(r.controla_stock,false);
  explicit(await rest(a,"rpc/eliminar_categoria_erp","POST",{p_id:cat}),/Categoría con productos/);
  const free=await rpc(a,"guardar_categoria_erp",{p_id:null,p_nombre:"Categoría vacía",p_activo:true});
  await rpc(a,"guardar_categoria_erp",{p_id:free,p_nombre:"Categoría vacía editada",p_activo:false});
  await rpc(a,"eliminar_categoria_erp",{p_id:free});
  assert.equal((await rows(a,"categorias_catalogo","id",free)).length,0);
  denied(await rest(s,"categorias_catalogo?select=*"));
 });
 await test("01-inactivar-producto-con-historial",async()=>{
  const q=await approved(),before=await header(q.doc),items=await rows(a,"cotizacion_items","cotizacion_id",q.doc);
  const k=await rows(a,"movimientos_kardex","producto_id",product.id);assert.ok(k.length>0);
  const p=(await rpc(a,"detalle_catalogo_erp",{producto:product.id}))[0];
  const cost=ok(await a.from("producto_costos").select("costo").eq("id",p.id).single(),"costo histórico").costo;
  await rpc(a,"guardar_catalogo_erp",{p:{...p,costo:cost,activo:false}});
  try{
   assert.equal((await rpc(a,"detalle_catalogo_erp",{producto:p.id}))[0].activo,false);
   assert.deepEqual(await header(q.doc),before);assert.deepEqual(await rows(a,"cotizacion_items","cotizacion_id",q.doc),items);
   assert.deepEqual(await rows(a,"movimientos_kardex","producto_id",p.id),k);
   assert.throws(()=>sql("delete from public.productos where id='"+uuid(p.id)+"';"),/Inactivar el producto/);
   const o=await convert(q);const material=await rows(a,"orden_trabajo_items","orden_id",o);assert.equal(material.length,1);assert.equal(material[0].nombre,items[0].nombre);
   const vehicle=await rpc(s,"registrar_vehiculo",{p:{cliente_id:"",nombre:"Cliente ficticio",placa:"ACINACT",marca:"CI",modelo:"CI",kilometraje:1}});
   const visit=await rpc(s,"ingresar_visita",{p:{vehiculo_id:vehicle,kilometraje:2,combustible:"1/2"}});
   explicit(await rest(s,"rpc/guardar_cotizacion_erp","POST",{p:{visita_id:visit,descripcion:"Producto inactivo",items:[line()]}}),/Producto inactivo/);
  }finally{await rpc(a,"guardar_catalogo_erp",{p:{...p,costo:cost,activo:true}});}
 });
}

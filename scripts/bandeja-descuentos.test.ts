import assert from "node:assert/strict";
import {test} from "node:test";
import {baseKardex,uuid,usuarios} from "./kardex-fixture.ts";
import {bandejaDescuentos,filtroBandejaDesc} from "../src/lib/sistema/bandeja-descuentos.ts";

test("PT-29.2: bandeja distingue solicitud vigente, obsoleta y decisión histórica",async()=>{
 const {db,usar,superusuario}=await baseKardex();
 const linea={producto_id:null,tipo:null,descripcion:"Servicio ficticio",unidad:"SERV",cantidad:"1",precio:"100.00",descuento:"15.00",afectacion:"gravado"};
 try{
  await db.query("update public.perfiles set max_descuento=10 where id=$1",[usuarios.vendedor]);
  await db.exec("update public.parametros_erp set descuento_maximo_porcentaje=10");
  await usar("vendedor");
  const crear=async(id:string)=>{
   await db.query("select public.crear_cotizacion($1,null,null,'Cliente ficticio',7,'','',$2::jsonb)",[id,JSON.stringify([linea])]);
   return (await db.query<{r:string}>("select public.solicitar_descuento_cotizacion($1,'Descuento para cliente') r",[id])).rows[0].r;
  };
  const a=uuid(0xa111),b=uuid(0xa112),c=uuid(0xa113);
  const aut=await crear(a);await crear(b);await crear(c);
  const revision=(await db.query<{revision:number}>("select revision from public.cotizaciones_erp where id=$1",[b])).rows[0].revision;
  await db.query("select public.guardar_borrador($1,$2,$3,7,'','',$4::jsonb)",[b,uuid(0xa114),revision,JSON.stringify([{...linea,descuento:"20.00"}])]);
  await assert.rejects(db.query("select public.bandeja_descuentos_erp()"),/Acceso denegado/);
  await usar("admin");
  await db.query("select public.resolver_descuento_cotizacion($1,$2,true,'Autorizado de prueba')",[a,aut]);
  const leer=async(estado:string,limite=50,desde=0)=>bandejaDescuentos.parse((await db.query<{r:unknown}>("select public.bandeja_descuentos_erp($1,$2,$3) r",[estado,limite,desde])).rows[0].r);
  const pendientes=await leer("pendientes");
  assert.equal(pendientes.cantidad,2);
  assert.equal(pendientes.filas.find(x=>x.cotizacion_id===b)?.resoluble,false);
  assert.equal(pendientes.filas.find(x=>x.cotizacion_id===c)?.resoluble,true);
  const h=await leer("historial");
  assert.equal(h.cantidad,3);
  assert.equal(h.filas.find(x=>x.cotizacion_id===a)?.estado,"aprobada");
  const p1=await leer("historial",1,0),p2=await leer("historial",1,1);
  assert.notEqual(p1.filas[0].id,p2.filas[0].id);
  await usar("caja");
  await assert.rejects(db.query("select public.bandeja_descuentos_erp()"),/Acceso denegado/);
  await superusuario();
  assert.equal((await db.query<{n:number}>("select count(*)::int n from privado.autorizaciones_descuento_cotizacion")).rows[0].n,3);
 }finally{await db.close();}
});
test("filtro de bandeja acota la paginación",()=>{
 assert.deepEqual(filtroBandejaDesc({estado:"historial",pagina:"2"}),{estado:"historial",pagina:2,desde:50});
 assert.equal(filtroBandejaDesc({pagina:"9999"}).desde,100000);
 assert.equal(filtroBandejaDesc({pagina:"-1"}).pagina,1);
});

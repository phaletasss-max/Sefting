import assert from "node:assert/strict";
import {test} from "node:test";
import {generarTokenCliente,huellaCliente,tokenCliente,origenCliente,ipCliente,cotizacionPublica} from "../src/lib/sistema/enlace-cliente.ts";
test("PT-24.2: token de 256 bits canónico, hash, dominio HTTPS e IP confiable",()=>{
 const a=generarTokenCliente(),b=generarTokenCliente();
 assert.equal(a.token.length,43);assert.equal(a.huella.length,64);assert.equal(huellaCliente(a.token),a.huella);
 assert.notEqual(a.token,b.token);assert.notEqual(a.huella,b.huella);
 assert.equal(tokenCliente.safeParse(a.token+"=").success,false);
 assert.equal(origenCliente("https://cliente.example.com"),"https://cliente.example.com");
 for(const v of ["http://example.com","https://user@example.com","https://example.com/c","https://example.com/?x=1"])assert.equal(origenCliente(v),null);
 const h=new Headers({"x-vercel-forwarded-for":"192.0.2.1","x-forwarded-for":"1.1.1.1"});
 assert.equal(ipCliente(h,true),"192.0.2.1");assert.equal(ipCliente(h,false),null);
 h.set("x-vercel-forwarded-for","192.0.2.1, 192.0.2.2");assert.equal(ipCliente(h,true),null);
});
test("contrato público rechaza importes no conciliados y campos internos",()=>{
 const d={vence:"2026-12-08T00:00:00Z",subtotal:100,igv:18,total:118,condiciones:"",garantia:"",lineas:[{orden:1,descripcion:"Servicio",cantidad:1,unidad:"SERV",total:118}]};
 assert.equal(cotizacionPublica.safeParse(d).success,true);
 assert.equal(cotizacionPublica.safeParse({...d,costo:50}).success,false);
 assert.equal(cotizacionPublica.safeParse({...d,total:119}).success,false);
});

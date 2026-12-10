import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex } from "./kardex-fixture.ts";
import { claseArchivoFiscal, rutaFiscal, urlArchivoFiscal, recuperarArchivoFiscal } from "../src/lib/sistema/cpe/archivo-fiscal.ts";

const origen="https://archivos.example.com";
const bytes=(s:string)=>new TextEncoder().encode(s);
test("PT-14.3: exige origen exacto, HTTPS y no permite rutas manipuladas",()=>{
  assert.equal(urlArchivoFiscal(origen+"/a.xml",origen),origen+"/a.xml");
  for(const url of ["http://archivos.example.com/a","https://archivos.example.com.evil.com/a","https://archivos.example.com@evil.com/a","https://127.0.0.1/a","https://archivos.example.com:8443/a"])
    assert.equal(urlArchivoFiscal(url,origen),null);
  assert.equal(urlArchivoFiscal(origen+"/a",undefined),null);
  assert.throws(()=>rutaFiscal("cpe","../a","xml"));
});
test("PT-14.3: recuperación sin credenciales ni redirecciones, formatos separados",async()=>{
  const xml='<?xml version="1.0"?><Invoice xmlns="urn:test"></Invoice>';
  const fake:typeof fetch=async (_url,init)=>{
    assert.equal(init?.redirect,"error");assert.equal(init?.credentials,"omit");assert.equal(init?.headers,undefined);
    return new Response(xml);
  };
  assert.deepEqual(await recuperarArchivoFiscal(origen+"/a.xml","xml",origen,fake),bytes(xml));
  await assert.rejects(recuperarArchivoFiscal(origen+"/a.xml","pdf",origen,fake),/Formato/);
  await assert.rejects(recuperarArchivoFiscal(origen+"/a.xml","xml",origen,async()=>new Response("x",{headers:{"content-length":"8388609"}})),/límite/);
  assert.equal(claseArchivoFiscal(bytes("<html>error</html>"),"xml"),null);
  assert.equal(claseArchivoFiscal(bytes("<ApplicationResponse></ApplicationResponse>"),"cdr")?.extension,"xml");
  assert.equal(claseArchivoFiscal(Uint8Array.from([80,75,3,4]),"cdr")?.extension,"zip");
  assert.equal(claseArchivoFiscal(bytes("%PDF-1.7"),"pdf")?.extension,"pdf");
});
test("PT-14.3: bucket privado, solo admin y caja leen, usuarios no escriben",async()=>{
  const {db,usar}=await baseKardex();
  try {
    const b=await db.query<{public:boolean;file_size_limit:number}>("select public,file_size_limit from storage.buckets where id='archivo-fiscal'");
    assert.equal(b.rows[0].public,false);
    assert.equal(Number(b.rows[0].file_size_limit),8388608);
    await db.exec("insert into storage.objects(bucket_id,name) values ('archivo-fiscal','cpe/prueba/xml')");
    for(const rol of ["admin","caja","vendedor","mecanico"] as const){
      await usar(rol);
      const q=await db.query<{n:number}>("select count(*)::int n from storage.objects where bucket_id='archivo-fiscal'");
      assert.equal(q.rows[0].n,["admin","caja"].includes(rol)?1:0);
      await assert.rejects(db.exec("insert into storage.objects(bucket_id,name) values ('archivo-fiscal','otro')"),/row-level security/);
    }
  } finally {await db.close();}
});

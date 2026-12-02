import assert from "node:assert/strict";
import {test} from "node:test";
import {demoConfig,requestDemo,queryPayload,demoArtifactUrl,fetchDemoArtifact,matchingDemoAcceptance} from "../src/lib/sistema/cpe-demo.ts";
const env={CPE_MODO:"demo",CPE_DEMO_URL:"https://api.pse.pe/api/v1/test-only",CPE_DEMO_TOKEN:"fake-token",CPE_DEMO_RUC:"20000000001",CPE_DEMO_SERIE_FACTURA:"F001",CPE_DEMO_SERIE_BOLETA:"B001",CPE_DEMO_SUPABASE_URL:"http://localhost:54321",NEXT_PUBLIC_SUPABASE_URL:"http://localhost:54321",SUPABASE_SERVICE_ROLE_KEY:"synthetic",CPE_DEMO_RECEPTOR_DOCUMENTOS:"12345678"};
test("F5 adapter fails closed outside demo",()=>{
 assert.ok(demoConfig(env));assert.equal(demoConfig({...env,VERCEL_ENV:"production"}),null);assert.equal(demoConfig({...env,CPE_MODO:"production"}),null);
 assert.equal(demoConfig({...env,CPE_DEMO_URL:"https://api.nubefact.com/api/v1/test"}),null);assert.equal(demoConfig({...env,NEXT_PUBLIC_SUPABASE_URL:"https://other.example.test"}),null);
});
test("F5 provider transport preserves identity and uncertain status; no network",async()=>{
 const config=demoConfig(env)!;const payload={operacion:"generar_comprobante",tipo_de_comprobante:1,serie:"F001",numero:1};
 const response=await requestDemo(config,payload,async(url,init)=>{
  assert.equal(url,config.endpoint);assert.equal(init?.redirect,"error");assert.equal(init?.method,"POST");assert.deepEqual(JSON.parse(String(init?.body)),payload);
  return new Response(JSON.stringify({aceptada_por_sunat:true,sunat_responsecode:"0",serie:"F001",numero:1,tipo_de_comprobante:1}),{status:200});
 });
 assert.equal(response.status,200);assert.equal(response.body.aceptada_por_sunat,true);
 const failure=await requestDemo(config,payload,async()=>{throw new Error("timeout");});assert.equal(failure.status,0);
 assert.deepEqual(queryPayload(payload),{operacion:"consultar_comprobante",tipo_de_comprobante:1,serie:"F001",numero:1});
});

test("F5 archivos: mismo origen/cuenta, límite, tipo y ausencia de red real",async()=>{
 const config=demoConfig(env)!;const good=config.endpoint+"/pdf";
 assert.equal(demoArtifactUrl(config.endpoint,good),good);
 for(const bad of ["https://other.example.test/pdf","http://api.pse.pe/api/v1/test-only/pdf","https://api.pse.pe/api/v1/other/pdf","https://api.pse.pe/api/v1/test-only/%2e%2e/other/pdf"])assert.equal(demoArtifactUrl(config.endpoint,bad),null);
 const p={tipo_de_comprobante:1,serie:"F001",numero:1};
 const b={aceptada_por_sunat:true,sunat_responsecode:"0",...p};
 assert.equal(matchingDemoAcceptance(p,b,200),true);assert.equal(matchingDemoAcceptance(p,{...b,numero:2},200),false);
 const file=await fetchDemoArtifact(config,"pdf",good,async()=>new Response("%PDF-1.4\nfixture"));
 assert.ok(file);assert.equal(file.mime,"application/pdf");
 assert.equal(await fetchDemoArtifact(config,"pdf",good,async()=>new Response("<html>error</html>")),null);
 assert.equal(await fetchDemoArtifact(config,"pdf",good,async()=>new Response("large",{headers:{"content-length":"9000000"}})),null);
 assert.equal(await fetchDemoArtifact(config,"xml",config.endpoint+"/xml",async()=>new Response("<?xml version='1.0'?><!DOCTYPE Invoice><Invoice/>")),null);
});

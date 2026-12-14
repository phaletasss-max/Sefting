import assert from "node:assert/strict";
import {test} from "node:test";
import {archivoFirmaDescargable} from "../src/lib/sistema/versiones-firma-acta.ts";

test("la descarga histórica exige firma vigente y metadatos completos",()=>{
 const valido={sha256:"a".repeat(64),bytes:1200,anulada:null};
 assert.equal(archivoFirmaDescargable(valido,null),true);
 assert.equal(archivoFirmaDescargable(valido,"2026-12-14T10:00:00Z"),false);
 assert.equal(archivoFirmaDescargable({...valido,anulada:"2026-12-14T10:00:00Z"},null),false);
 assert.equal(archivoFirmaDescargable({...valido,sha256:null},null),false);
 assert.equal(archivoFirmaDescargable({...valido,bytes:null},null),false);
 assert.equal(archivoFirmaDescargable({...valido,bytes:0},null),false);
});

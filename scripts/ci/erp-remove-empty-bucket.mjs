// Only remove the empty fixture bucket from the disposable local stack.
import assert from "node:assert/strict";
import {createClient} from "@supabase/supabase-js";
const url=process.env.ERP_TEST_SUPABASE_URL,key=process.env.ERP_TEST_SUPABASE_SERVICE_KEY;
assert.ok(url&&key&&process.env.ERP_TEST_CONFIRM==="DISPOSABLE_LOCAL"&&["localhost","127.0.0.1","[::1]"].includes(new URL(url).hostname),"Requiere Supabase local desechable");
const client=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const r=await client.storage.from("actas-privadas").list("",{limit:1});
assert.equal(r.error,null);assert.deepEqual(r.data,[]);
const deleted=await client.storage.deleteBucket("actas-privadas");assert.equal(deleted.error,null);
console.log("PASS Storage API: reversión del bucket vacío");

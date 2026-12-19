import assert from "node:assert/strict";
import { test } from "node:test";
import { problemaClave } from "../src/lib/sistema/clave-servicio.ts";

test("la clave de servicio mal copiada se detecta antes de usarla", () => {
  assert.equal(problemaClave(undefined), "falta");
  assert.equal(problemaClave("  \n"), "falta");
  assert.equal(problemaClave("sb_secret_ficticia••••••••"), "mal_pegada");
  assert.equal(problemaClave("sb_secret_\nficticia"), "mal_pegada");
  assert.equal(problemaClave("clave ficticia"), "mal_pegada");
  assert.equal(problemaClave("sb_secret_ficticia\n"), null);
  assert.equal(problemaClave("ficticia.con-puntos_y.guiones"), null);
});

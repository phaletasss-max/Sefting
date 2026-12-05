import assert from "node:assert/strict";
import { test } from "node:test";
import { registrarErrorServidor } from "../src/lib/sistema/registro-errores.ts";

test("el registro de errores deja una línea JSON sin la consulta de la URL", () => {
  const linea = registrarErrorServidor(
    Object.assign(new TypeError("x".repeat(400)), { digest: "123" }),
    { path: "/sistema/clientes?q=40000001", method: "GET" },
    {
      routerKind: "App Router",
      routePath: "/sistema/clientes",
      routeType: "render",
    },
  );
  assert.ok(linea.startsWith("[sefting-error] "));
  const datos = JSON.parse(linea.slice("[sefting-error] ".length));
  assert.equal(datos.camino, "/sistema/clientes");
  assert.equal(datos.nombre, "TypeError");
  assert.equal(datos.mensaje.length, 300);
  assert.equal(datos.digest, "123");
  assert.ok(!linea.includes("40000001"));
  assert.equal(
    JSON.parse(
      registrarErrorServidor(
        "texto",
        { path: "/", method: "POST" },
        { routerKind: "App Router", routePath: "/", routeType: "action" },
      ).slice(16),
    ).mensaje,
    "texto",
  );
});

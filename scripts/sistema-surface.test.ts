import assert from "node:assert/strict";
import { test } from "node:test";
import { siteSurface, surfaceRoute } from "../src/lib/sistema/surface.ts";

test("la configuración predeterminada publica solo el sistema", () => {
  for (const value of [undefined, "", "admin", "error"])
    assert.equal(siteSurface(value), "admin");
  assert.equal(surfaceRoute("admin", "/"), "panel");
  assert.equal(surfaceRoute("admin", "/robots.txt"), "robots");
  for (const path of [
    "/sistema",
    "/sistema/login",
    "/sistema/documento/orden/prueba",
    "/media/logo-sefting.webp",
  ]) {
    assert.equal(surfaceRoute("admin", path), "pass");
  }
  for (const path of [
    "/cita",
    "/servicios/grua",
    "/repuestos",
    "/sitemap.xml",
    "/api/citas",
    "/c/token",
    "/o/token",
    "/sistema-paralelo",
  ]) {
    assert.equal(surfaceRoute("admin", path), "not-found");
  }
});
test("la landing requiere activación explícita y queda separada del panel", () => {
  assert.equal(siteSurface("landing"), "landing");
  assert.equal(surfaceRoute("landing", "/"), "pass");
  assert.equal(surfaceRoute("landing", "/servicios/grua"), "pass");
  assert.equal(surfaceRoute("landing", "/c/token"), "pass");
  assert.equal(surfaceRoute("landing", "/o/token"), "pass");
  assert.equal(surfaceRoute("landing", "/sistema"), "not-found");
  assert.equal(surfaceRoute("landing", "/sistema/login"), "not-found");
});

test("cron fiscal: excepción exacta solo en superficie admin; el endpoint exige su propio secreto", () => {
  assert.equal(surfaceRoute("admin", "/api/cron/consulta-fiscal"), "pass");
  assert.equal(
    surfaceRoute("landing", "/api/cron/consulta-fiscal"),
    "not-found",
  );
  for (const p of [
    "/api/cron",
    "/api/cron/consulta-fiscal/otro",
    "/api/cron/otro",
  ])
    assert.equal(surfaceRoute("admin", p), "not-found");
});
test("cada tarea programada en vercel.json pasa el bloqueo del panel", async () => {
  const { readFile } = await import("node:fs/promises");
  const { crons } = JSON.parse(
    await readFile(new URL("../vercel.json", import.meta.url), "utf8"),
  ) as { crons: { path: string }[] };
  assert.ok(crons.length > 0);
  for (const { path } of crons) {
    assert.equal(surfaceRoute("admin", path), "pass", path);
    assert.equal(surfaceRoute("landing", path), "not-found", path);
  }
});

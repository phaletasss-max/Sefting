import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import sharp from "sharp";
import { surfaceRoute } from "../src/lib/sistema/surface.ts";

type Reglas = Record<
  "paginaCacheable" | "estatico" | "limpia",
  (u: URL) => boolean
>;

test("PT-30.1: manifiesto instalable con alcance /sistema/ e íconos del tamaño declarado", async () => {
  const m = JSON.parse(
    await readFile("public/sistema/manifest.webmanifest", "utf8"),
  );
  assert.equal(m.scope, "/sistema/");
  assert.equal(m.start_url, "/sistema/taller");
  assert.equal(m.display, "standalone");
  assert.ok(m.name && m.short_name && m.short_name.length <= 12);
  assert.ok(m.icons.some((i: { purpose: string }) => i.purpose === "maskable"));
  for (const lado of [192, 512])
    assert.ok(
      m.icons.some(
        (i: { sizes: string; purpose: string }) =>
          i.sizes === `${lado}x${lado}` && i.purpose === "any",
      ),
      `falta ícono ${lado}`,
    );
  for (const i of m.icons as { src: string; sizes: string; type: string }[]) {
    assert.match(i.src, /^\/sistema\/icono-[a-z0-9-]+\.png$/);
    const meta = await sharp(await readFile("public" + i.src)).metadata();
    assert.equal(i.type, "image/png");
    assert.equal(meta.format, "png");
    assert.equal(`${meta.width}x${meta.height}`, i.sizes);
  }
  // Los archivos de la app solo existen en el panel, no en el sitio público.
  for (const ruta of ["/sistema/sw.js", "/sistema/manifest.webmanifest"]) {
    assert.equal(surfaceRoute("admin", ruta), "pass");
    assert.equal(surfaceRoute("landing", ruta), "not-found");
  }
});

test("PT-30.1: el service worker solo guarda «Mis órdenes» y los estáticos, y limpia al iniciar sesión", async () => {
  const fuente = await readFile("public/sistema/sw.js", "utf8");
  const eventos: string[] = [];
  const self = {
    location: { origin: "https://panel.example" },
    addEventListener: (tipo: string) => eventos.push(tipo),
  } as Record<string, unknown>;
  runInNewContext(fuente, { self, URL, caches: {}, fetch: () => undefined });
  assert.deepEqual(eventos.sort(), ["activate", "fetch", "install", "message"]);
  const r = self.SeftingSW as Reglas;
  const u = (p: string) => new URL(p, "https://panel.example");
  assert.ok(r.paginaCacheable(u("/sistema/taller")));
  for (const p of [
    "/sistema/taller?placa=ABC",
    "/sistema/taller/visita/1",
    "/sistema/ventas",
    "/sistema",
    "/sistema/documento/orden/1",
  ])
    assert.ok(!r.paginaCacheable(u(p)), p);
  assert.ok(!r.paginaCacheable(new URL("https://otro.example/sistema/taller")));
  assert.ok(r.estatico(u("/_next/static/chunks/app.js")));
  assert.ok(!r.estatico(u("/_next/image?url=x")));
  assert.ok(!r.estatico(new URL("https://otro.example/_next/static/a.js")));
  assert.ok(r.limpia(u("/sistema/login")));
  assert.ok(r.limpia(u("/sistema/login?error=1")));
  assert.ok(!r.limpia(u("/sistema/taller")));
  // Solo GET: las acciones del servidor (POST) nunca pasan por la caché.
  assert.match(fuente, /if \(req\.method !== "GET"\) return;/);

  const pagina = await readFile("public/sistema/sin-conexion.html", "utf8");
  assert.ok(
    !/https?:\/\//.test(pagina),
    "la página sin conexión no carga recursos externos",
  );
  assert.match(fuente, /sin-conexion\.html/);
});

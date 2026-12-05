import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("los datos de ejemplo se cargan solo en una base de pruebas y no se duplican", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const archivo of (await readdir("supabase/migrations"))
      .filter((x) => x.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    const datos = await readFile("supabase/datos-ejemplo.sql", "utf8");

    // Sin la confirmación explícita no hace nada.
    await assert.rejects(db.exec(datos), /Primero ejecuta/);
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.clientes",
        )
      ).rows[0].n,
      0,
    );

    await db.query("select set_config('sefting.datos_ejemplo','si',false)");
    await db.exec(datos);
    await db.exec(datos); // segunda vez: no duplica
    const cuenta = async (tabla: string) =>
      (
        await db.query<{ n: number }>(
          `select count(*)::int n from public.${tabla}`,
        )
      ).rows[0].n;
    assert.equal(await cuenta("clientes"), 3);
    assert.equal(await cuenta("vehiculos"), 4);
    assert.equal(await cuenta("productos"), 8);
    assert.equal(await cuenta("existencias"), 5);

    // Una base con datos reales (como producción) lo rechaza.
    await db.exec(
      "insert into public.clientes(legacy_id,nombre) values ('CLI-REAL','Cliente importado')",
    );
    await assert.rejects(db.exec(datos), /ya tiene datos reales/);
  } finally {
    await db.close();
  }
});

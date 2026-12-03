import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("el diagnóstico de esquema identifica faltantes y solo está disponible para administración con MFA", async () => {
  const db = await PGlite.create();
  const admin = "00000000-0000-4000-8000-000000000101";
  const caja = "00000000-0000-4000-8000-000000000102";

  async function autenticar(id: string, aal: "aal1" | "aal2") {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [id, JSON.stringify({ aal })],
    );
  }

  const diagnostico = () =>
    db.query<{ modulos: Record<string, boolean> }>(
      "select public.diagnostico_erp() as modulos",
    );

  try {
    await db.exec("create role anon; create role authenticated; create role service_role bypassrls;");
    await createAuthFixture(db);
    const migraciones = (await readdir("supabase/migrations"))
      .filter((archivo) => archivo.endsWith(".sql") && archivo <= "20261203001300_diagnostico_erp.sql")
      .sort();
    for (const archivo of migraciones) {
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    }
    for (const [id, rol] of [[admin, "admin"], [caja, "caja"]]) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Perfil diagnóstico',$2,false)",
        [id, rol],
      );
    }

    await db.exec("set role anon");
    await assert.rejects(diagnostico, /permission denied/);
    await autenticar(caja, "aal2");
    await assert.rejects(diagnostico, /Acceso denegado/);
    await autenticar(admin, "aal1");
    await assert.rejects(diagnostico, /Acceso denegado/);
    await autenticar(admin, "aal2");
    assert.deepEqual((await diagnostico()).rows[0].modulos, {
      clientes: true,
      taller: true,
      mantenimiento: true,
      ventas: true,
      inventario: true,
      repuestos_taller: true,
      mostrador: true,
      devoluciones: true,
      compras: true,
      caja: true,
      reportes: true,
      documentos_internos: true,
    });

    await db.exec("reset role; drop function public.recibir_compra_erp(uuid,text,date)");
    await autenticar(admin, "aal2");
    const { compras, taller } = (await diagnostico()).rows[0].modulos;
    assert.equal(compras, false);
    assert.equal(taller, true);
  } finally {
    await db.close();
  }
});

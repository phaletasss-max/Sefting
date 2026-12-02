import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("el panel aplica roles, MFA, cambio de contraseña y auditoría en PostgreSQL", async () => {
  const db = await PGlite.create();
  const admin = "00000000-0000-4000-8000-000000000001",
    vendedor = "00000000-0000-4000-8000-000000000002",
    mecanico = "00000000-0000-4000-8000-000000000003",
    caja = "00000000-0000-4000-8000-000000000004";
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const migration of (await readdir("supabase/migrations"))
      .filter((file) => file.endsWith(".sql"))
      .sort())
      await db.exec(await readFile("supabase/migrations/" + migration, "utf8"));
    for (const [id, rol] of [
      [admin, "admin"],
      [vendedor, "vendedor"],
      [mecanico, "mecanico"],
      [caja, "caja"],
    ]) {
      await db.query(
        "insert into auth.users(id,encrypted_password) values ($1,'fixture')",
        [id],
      );
      await db.query(
        "insert into public.perfiles(id,nombre,rol) values ($1,'Usuario de prueba',$2)",
        [id, rol],
      );
      await db.query(
        "update auth.users set encrypted_password='fixture-cambiada' where id=$1",
        [id],
      );
    }
    await db.exec(
      "insert into public.productos(legacy_id,slug,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('p','filtro','Filtro','Repuestos','Prueba','','UND','almacenable',true,12,24);",
    );
    await db.exec(
      "insert into public.existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico) values ('e1','p','almacen1',2),('e2','p','almacen2',3);",
    );
    async function as(id: string, aal = "aal1") {
      await db.exec("reset role; set role authenticated");
      await db.query(
        "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
        [id, JSON.stringify({ aal })],
      );
    }
    async function profileCount() {
      return (
        await db.query("select count(*)::int as count from public.perfiles")
      ).rows[0];
    }
    await db.exec("set role anon;");
    await assert.rejects(
      db.query("select * from public.perfiles"),
      /permission denied/,
    );
    for (const [id, expected] of [
      [vendedor, 1],
      [mecanico, 0],
      [caja, 1],
    ] as const) {
      await as(id);
      assert.deepEqual(await profileCount(), { count: 1 });
      assert.deepEqual(
        (await db.query("select * from public.auditoria")).rows,
        [],
      );
      await assert.rejects(
        db.query("select costo from public.productos"),
        /permission denied/,
      );
      const stock = (
        await db.query(
          "select * from public.consultar_existencias_sistema('filtro',1)",
        )
      ).rows;
      assert.equal(stock.length, expected);
      if (stock.length)
        assert.equal(
          Number((stock[0] as { existencia: number }).existencia),
          5,
        );
      if (stock.length)
        assert.deepEqual(Object.keys(stock[0] as object), [
          "nombre",
          "categoria",
          "marca",
          "unidad",
          "existencia",
        ]);
      const found = (
        await db.query(
          "select * from public.buscar_productos_sistema('filtro')",
        )
      ).rows;
      assert.equal(found.length, expected);
      if (found.length)
        assert.deepEqual(Object.keys(found[0] as object), [
          "slug",
          "nombre",
          "categoria",
          "marca",
        ]);
      assert.deepEqual(
        (
          await db.query(
            "update public.perfiles set rol='admin' where id=$1 returning id",
            [id],
          )
        ).rows,
        [],
      );
    }
    await as(admin);
    assert.deepEqual(await profileCount(), { count: 1 });
    await as(admin, "aal2");
    assert.deepEqual(await profileCount(), { count: 4 });
    await assert.rejects(
      db.query(
        "update public.perfiles set debe_cambiar_password=false where id=$1",
        [vendedor],
      ),
      /permission denied/,
    );
    await db.query("update public.perfiles set activo=false where id=$1", [
      vendedor,
    ]);
    assert.deepEqual(
      (
        await db.query(
          "select actor_id from public.auditoria where tabla='perfiles' and despues->>'activo'='false'",
        )
      ).rows,
      [{ actor_id: admin }],
    );
    await as(vendedor);
    assert.deepEqual(
      (
        await db.query(
          "select * from public.buscar_productos_sistema('filtro')",
        )
      ).rows,
      [],
    );
    await db.exec("reset role;");
    await db.query(
      "update public.perfiles set debe_cambiar_password=true where id=$1",
      [admin],
    );
    await as(admin, "aal2");
    assert.deepEqual(await profileCount(), { count: 1 });
  } finally {
    await db.close();
  }
});

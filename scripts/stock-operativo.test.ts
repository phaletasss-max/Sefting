import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("stock operativo conserva la apertura, rechaza saldo negativo y audita ajustes", async () => {
  const db = await PGlite.create();
  const admin = "00000000-0000-4000-8000-000000000061";
  const vendedor = "00000000-0000-4000-8000-000000000062";
  const mecanico = "00000000-0000-4000-8000-000000000063";
  const ajuste = "00000000-0000-4000-8000-000000000064";
  const salida = "00000000-0000-4000-8000-000000000065";

  async function sesion(id: string) {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', '{\"aal\":\"aal2\"}', false)",
      [id],
    );
  }

  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    const carpetas = (await readdir("supabase/migrations"))
      .filter(
        (nombre) =>
          nombre.endsWith(".sql") &&
          nombre <= "20261203000500_stock_operativo.sql",
      )
      .sort();
    for (const archivo of carpetas)
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));

    for (const [id, rol] of [
      [admin, "admin"],
      [vendedor, "vendedor"],
      [mecanico, "mecanico"],
    ]) {
      await db.query("insert into auth.users (id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id, nombre, rol, debe_cambiar_password) values ($1, 'Perfil de prueba', $2, false)",
        [id, rol],
      );
    }
    await db.exec(
      "insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo) values ('REP-1','Filtro de aceite','Filtros','Prueba','','UND','almacenable',true)",
    );
    await sesion(admin);
    assert.deepEqual(
      (await db.query("select * from public.almacenes_stock_erp()")).rows,
      [{ id: "principal" }],
    );
    await db.exec(
      "reset role; set role service_role; insert into public.existencias values ('S-1','REP-1','ALM01',12),('S-2','REP-1','ALM02',3)",
    );
    await sesion(admin);
    assert.deepEqual(
      (
        await db.query(
          "select almacen, existencia::text from public.buscar_stock_erp('REP-1')",
        )
      ).rows,
      [
        { almacen: "ALM01", existencia: "12" },
        { almacen: "ALM02", existencia: "3" },
      ],
    );

    const ajustar = (diferencia: number) =>
      db.query("select public.ajustar_stock_erp($1,'REP-1','ALM01',$2)", [
        ajuste,
        diferencia,
      ]);
    const primero = (await ajustar(-2)).rows;
    assert.deepEqual((await ajustar(-2)).rows, primero);
    await assert.rejects(ajustar(-3), /referencia corresponde a otro ajuste/);
    assert.equal(
      (
        await db.query<{ existencia: string }>(
          "select existencia::text from public.consultar_existencias_sistema('Filtro',1)",
        )
      ).rows[0].existencia,
      "13.0000",
    );

    await db.exec("reset role");
    await assert.rejects(
      db.query(
        "select privado.mover_stock_erp('REP-1','ALM02',-4,'venta',$1)",
        [salida],
      ),
      /Stock insuficiente/,
    );
    await db.query(
      "select privado.mover_stock_erp('REP-1','ALM02',-3,'venta',$1)",
      [salida],
    );
    assert.equal(
      (
        await db.query<{ fisico: string }>(
          "select fisico::text from public.existencias where legacy_id='S-1'",
        )
      ).rows[0].fisico,
      "12",
    );

    await db.exec("set role service_role");
    await db.exec(
      "insert into public.existencias values ('S-1','REP-1','ALM01',12) on conflict (legacy_id) do update set fisico=excluded.fisico",
    );
    await assert.rejects(
      db.exec("update public.existencias set fisico=20 where legacy_id='S-1'"),
      /no se puede volver a importar/,
    );

    await sesion(vendedor);
    await assert.rejects(ajustar(1), /Acceso denegado/);
    await assert.rejects(
      db.query(
        "select privado.mover_stock_erp('REP-1','ALM01',2,'compra',$1)",
        [salida],
      ),
      /permission denied/,
    );
    assert.deepEqual(
      (
        await db.query(
          "select tipo, variacion::text from public.kardex_stock_erp('Filtro','ALM02',1)",
        )
      ).rows,
      [{ tipo: "venta", variacion: "-3.0000" }],
    );

    await sesion(mecanico);
    assert.equal(
      (await db.query("select * from public.buscar_stock_erp('REP-1')")).rows
        .length,
      0,
    );
    assert.equal(
      (await db.query("select * from public.kardex_stock_erp('','',1)")).rows
        .length,
      0,
    );

    await db.exec(
      "reset role; update public.productos set activo=false where legacy_id='REP-1'",
    );
    await assert.rejects(
      db.query(
        "select privado.mover_stock_erp('REP-1','ALM02',3,'compra',$1)",
        [salida],
      ),
      /Repuesto almacenable no disponible/,
    );
    await db.query(
      "select privado.mover_stock_erp('REP-1','ALM02',3,'devolucion',$1)",
      [salida],
    );

    await sesion(admin);
    assert.equal(
      (await db.query("select * from public.kardex_stock_erp('','',1)")).rows
        .length,
      3,
    );
    assert.equal(
      (
        await db.query(
          "select * from public.auditoria where tabla='movimientos_stock_erp'",
        )
      ).rows.length,
      3,
    );
  } finally {
    await db.close();
  }
});

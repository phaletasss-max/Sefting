import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("mostrador conserva el precio con IGV, revierte stock y protege los cobros", async () => {
  const db = await PGlite.create();
  const vendedor = "00000000-0000-4000-8000-000000000081";
  const admin = "00000000-0000-4000-8000-000000000082";
  const venta = "00000000-0000-4000-8000-000000000083";
  const segunda = "00000000-0000-4000-8000-000000000084";
  const cobro = "00000000-0000-4000-8000-000000000085";
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const file of (await readdir("supabase/migrations"))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    }
    for (const [id, rol] of [
      [vendedor, "vendedor"],
      [admin, "admin"],
    ]) {
      await db.query("insert into auth.users (id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Usuario de prueba',$2,false)",
        [id, rol],
      );
    }
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista,costo)
      values ('REP-A','Repuesto A','Categoría','Prueba','','UND','almacenable',true,2.25,1.2),
        ('REP-B','Repuesto B','Categoría','Prueba','','UND','almacenable',true,1.00,null);
      insert into public.existencias values ('ST-1','REP-A','SEDE1',6),('ST-2','REP-B','SEDE1',1);
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista)
      select 'SIN-STOCK-' || n, 'Repuesto 0 ' || n, 'Categoría', 'Prueba', '', 'UND', 'almacenable', true, 1.00
      from generate_series(1,35) as n;
    `);
    async function usar(id: string) {
      await db.exec("reset role; set role authenticated");
      await db.query(
        "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims','{\"aal\":\"aal2\"}',false)",
        [id],
      );
    }
    const itemA = {
      producto: "REP-A",
      almacen: "SEDE1",
      cantidad: "3",
      precio: "2.25",
    };
    const itemB = {
      producto: "REP-B",
      almacen: "SEDE1",
      cantidad: "2",
      precio: "1.00",
    };
    const crear = (id: string, items: (typeof itemA)[]) =>
      db.query(
        "select public.crear_venta_mostrador($1,null,$2::jsonb) as venta",
        [id, JSON.stringify(items)],
      );
    const stock = async () =>
      (
        await db.query<{ existencia: number }>(
          "select existencia from public.buscar_stock_erp('REP-A') where almacen = 'SEDE1'",
        )
      ).rows[0]?.existencia;
    // Saldo valorizado del kardex (PT-01.3): se lee como superusuario y se vuelve a la sesión.
    const valorizado = async (volver: string) => {
      await db.exec("reset role");
      const fila = (
        await db.query<{ cantidad: string; valor: string }>(
          "select cantidad::float::text as cantidad, valor::text from public.saldos_stock_erp where producto_id='REP-A' and almacen='SEDE1'",
        )
      ).rows[0];
      await usar(volver);
      return fila;
    };
    const anular = (id: string) =>
      db.query(
        "select public.anular_venta_mostrador($1,'Venta solicitada por error')",
        [id],
      );
    await usar(vendedor);
    const catalogo = await db.query<{ precio: number }>(
      "select precio from public.buscar_productos_mostrador('REP-A')",
    );
    assert.equal(Number(catalogo.rows[0]?.precio), 2.25);
    assert.equal(
      (
        await db.query(
          "select * from public.buscar_productos_mostrador('Repuesto')",
        )
      ).rows.length,
      2,
    );
    await assert.rejects(
      crear(venta, [{ ...itemA, precio: "2.24" }]),
      /precio mostrado/,
    );
    await assert.rejects(crear(venta, [itemA, itemB]), /Stock insuficiente/);
    assert.equal(Number(await stock()), 6);
    assert.equal(
      (await db.query("select id from public.ventas_taller")).rows.length,
      0,
    );

    await crear(venta, [itemA]);
    await crear(venta, [itemA]);
    assert.equal(Number(await stock()), 3);
    assert.deepEqual(await valorizado(vendedor), {
      cantidad: "3",
      valor: "3.60",
    });
    await db.exec("reset role");
    assert.deepEqual(
      (
        await db.query(
          "select costo_unitario::float as unitario, costo_total::text as total from public.costos_venta_erp where venta_id=$1",
          [venta],
        )
      ).rows,
      [{ unitario: 1.2, total: "3.60" }],
    );
    await usar(vendedor);
    await assert.rejects(
      crear(venta, [{ ...itemA, cantidad: "2" }]),
      /otra venta/,
    );
    const totales = await db.query(
      "select subtotal::text,igv::text,total::text,placa,visita_id from public.resumen_ventas_taller",
    );
    assert.deepEqual(totales.rows, [
      {
        subtotal: "5.72",
        igv: "1.03",
        total: "6.75",
        placa: null,
        visita_id: null,
      },
    ]);
    await assert.rejects(anular(venta), /Acceso denegado/);

    await db.exec(
      "reset role; update public.productos set activo=false where legacy_id='REP-A'",
    );
    await usar(admin);
    await anular(venta);
    await anular(venta);
    await assert.rejects(
      db.query(
        "select public.registrar_cobro_taller($1,$2,1,'efectivo',null)",
        [cobro, venta],
      ),
      /venta está anulada/,
    );
    const trasAnular = await db.query<{
      resumen: { ventas_mes: number; saldo_pendiente: number };
    }>("select public.indicadores_ventas_taller() as resumen");
    assert.equal(trasAnular.rows[0].resumen.ventas_mes, 0);
    assert.equal(trasAnular.rows[0].resumen.saldo_pendiente, 0);

    await db.exec(
      "reset role; update public.productos set activo=true where legacy_id='REP-A'",
    );
    await usar(admin);
    assert.equal(Number(await stock()), 6);
    assert.deepEqual(await valorizado(admin), { cantidad: "6", valor: "7.20" });
    await crear(segunda, [{ ...itemA, cantidad: "1" }]);
    await db.query(
      "select public.registrar_cobro_taller($1,$2,1,'efectivo',null)",
      [cobro, segunda],
    );
    await assert.rejects(anular(segunda), /tiene cobros registrados/);
    assert.equal(Number(await stock()), 5);
  } finally {
    await db.close();
  }
});

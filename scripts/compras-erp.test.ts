import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("compras: proveedores, recepción atómica y pagos sin duplicados", async () => {
  const db = await PGlite.create();
  const ids = {
    admin: "00000000-0000-4000-8000-000000000081",
    caja: "00000000-0000-4000-8000-000000000082",
    vendedor: "00000000-0000-4000-8000-000000000083",
    proveedor: "00000000-0000-4000-8000-000000000084",
    orden: "00000000-0000-4000-8000-000000000085",
    pago: "00000000-0000-4000-8000-000000000086",
    segundoPago: "00000000-0000-4000-8000-000000000087",
    turno: "00000000-0000-4000-8000-000000000088",
    ingreso: "00000000-0000-4000-8000-000000000089",
  };

  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const archivo of (await readdir("supabase/migrations"))
      .filter(
        (nombre) =>
          nombre.endsWith(".sql") &&
          (nombre <= "20261203000700_caja_erp.sql" ||
            nombre === "20261203001000_caja_pagos_proveedor.sql"),
      )
      .sort()) {
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    }
    for (const rol of ["admin", "caja", "vendedor"] as const) {
      await db.query("insert into auth.users (id) values ($1)", [ids[rol]]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Usuario de prueba',$2,false)",
        [ids[rol], rol],
      );
    }
    await db.exec(`
      insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo)
      values ('P-01','Filtro','Motor','Prueba','Insumo de prueba','ud','almacenable',true),
             ('P-02','Bujía','Motor','Prueba','Insumo de prueba','ud','almacenable',true);
      insert into public.existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico)
      values ('existencia-1','P-01','central',3);
    `);

    async function usar(rol: "admin" | "caja" | "vendedor") {
      await db.exec("reset role; set role authenticated");
      await db.query(
        "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
        [ids[rol], JSON.stringify({ aal: rol === "admin" ? "aal2" : "aal1" })],
      );
    }

    const crearProveedor = (nombre = "Proveedor Prueba") =>
      db.query("select public.crear_proveedor_erp($1,$2,'20123456789',null)", [
        ids.proveedor,
        nombre,
      ]);
    const detalle = [
      { producto: "P-01", almacen: "central", cantidad: "2", costo: "10.50" },
      { producto: "P-02", almacen: "central", cantidad: "3", costo: "5.20" },
    ];
    const crearOrden = (lineas = detalle) =>
      db.query("select public.crear_compra_erp($1,$2,$3)", [
        ids.orden,
        ids.proveedor,
        JSON.stringify(lineas),
      ]);
    const recibir = () =>
      db.query(
        "select public.recibir_compra_erp($1,' fac-01 ',date '2026-12-23')",
        [ids.orden],
      );
    const pagar = (id: string, importe: string) =>
      db.query(
        "select public.pagar_compra_erp($1,$2,$3,'efectivo','Comprobante 10')",
        [id, ids.orden, importe],
      );
    const saldoStock = () =>
      db.query<{ producto_id: string; existencia: string }>(
        "select producto_id,existencia::text from public.buscar_stock_erp('P-0') order by producto_id",
      );

    await usar("caja");
    await assert.rejects(crearProveedor(), /Acceso denegado/);
    await usar("admin");
    await crearProveedor();
    await crearProveedor();
    await assert.rejects(crearProveedor("Otro proveedor"), /otro proveedor/);
    await crearOrden();
    await crearOrden();
    await assert.rejects(crearOrden(detalle.slice(1)), /otra orden/);
    assert.equal(
      (await db.query("select id from public.compras_erp")).rows.length,
      1,
    );
    assert.equal(
      (await db.query("select id from public.lineas_compra_erp")).rows.length,
      2,
    );
    assert.equal(
      (await db.query("select id from public.resumen_cxp_erp")).rows.length,
      0,
    );

    await usar("caja");
    assert.equal(
      (await db.query("select id from public.compras_erp")).rows.length,
      0,
    );
    await assert.rejects(pagar(ids.pago, "15.00"), /debe estar recibida/);
    await assert.rejects(recibir(), /Acceso denegado/);

    await db.exec(
      "reset role; update public.productos set activo = false where legacy_id = 'P-02';",
    );
    await usar("admin");
    await assert.rejects(recibir(), /no disponible/);
    assert.equal(
      (await db.query("select id from public.resumen_cxp_erp")).rows.length,
      0,
    );
    assert.equal(Number((await saldoStock()).rows[0].existencia), 3);
    await db.exec(
      "reset role; update public.productos set activo = true where legacy_id = 'P-02';",
    );

    await usar("admin");
    await recibir();
    await recibir();
    const stock = (await saldoStock()).rows.map(
      ({ producto_id, existencia }) => [producto_id, Number(existencia)],
    );
    assert.deepEqual(stock, [
      ["P-01", 5],
      ["P-02", 3],
    ]);
    assert.deepEqual(
      (
        await db.query(
          "select referencia_proveedor,total::text,saldo::text from public.resumen_cxp_erp",
        )
      ).rows,
      [{ referencia_proveedor: "FAC-01", total: "36.60", saldo: "36.60" }],
    );
    await usar("caja");
    await pagar(ids.pago, "15.00");
    await pagar(ids.pago, "15.00");
    assert.deepEqual(
      (
        await db.query(
          "select movimiento_caja_id from public.pagos_proveedor_erp",
        )
      ).rows,
      [{ movimiento_caja_id: null }],
    );
    await assert.rejects(pagar(ids.pago, "16.00"), /otro pago/);
    await assert.rejects(pagar(ids.segundoPago, "21.61"), /excede el saldo/);
    await db.query("select public.abrir_turno_caja($1,20)", [ids.turno]);
    await assert.rejects(
      pagar(ids.segundoPago, "21.60"),
      /retiro excede el efectivo esperado/,
    );
    assert.deepEqual(
      (
        await db.query(
          "select pagado::text,saldo::text from public.resumen_cxp_erp",
        )
      ).rows,
      [{ pagado: "15.00", saldo: "21.60" }],
    );
    await db.query(
      "select public.registrar_movimiento_caja($1,$2,'ingreso',1.60,'Aporte de prueba')",
      [ids.ingreso, ids.turno],
    );
    await pagar(ids.segundoPago, "21.60");
    await pagar(ids.segundoPago, "21.60");
    assert.deepEqual(
      (
        await db.query(
          "select pagado::text,saldo::text from public.resumen_cxp_erp",
        )
      ).rows,
      [{ pagado: "36.60", saldo: "0.00" }],
    );
    assert.deepEqual(
      (
        await db.query(
          "select tipo,importe::text from public.caja_movimientos where turno_id=$1 and tipo='retiro'",
          [ids.turno],
        )
      ).rows,
      [{ tipo: "retiro", importe: "21.60" }],
    );

    await usar("vendedor");
    assert.equal(
      (await db.query("select id from public.resumen_cxp_erp")).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select id from public.lineas_compra_erp")).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select id from public.pagos_proveedor_erp")).rows.length,
      0,
    );
    await assert.rejects(pagar(ids.pago, "15.00"), /Acceso denegado/);
  } finally {
    await db.close();
  }
});

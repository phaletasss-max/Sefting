import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";
import { leerRetomada } from "../src/lib/sistema/ventas-suspendidas.ts";

// Productos, clientes y ventas ficticios.

test("una venta suspendida se guarda sin stock ni caja, se retoma y se cobra", async () => {
  const { db, usar } = await baseErp();
  const [s1, s2, s3] = [1, 2, 3].map(
    (n) => `00000000-0000-4000-8000-0000000032f${n}`,
  );
  const cliente = "00000000-0000-4000-8000-0000000032fa";
  const item = (producto: string, cantidad: string, precio = "2.25") => ({
    producto,
    almacen: "SEDE1",
    cantidad,
    precio,
  });
  const suspender = (id: string, items: unknown, c: string | null = null) =>
    db.query("select public.suspender_venta_erp($1,$2,$3::jsonb)", [
      id,
      c,
      JSON.stringify(items),
    ]);
  const stock = async () =>
    Number(
      (
        await db.query<{ e: string }>(
          "select existencia::text as e from privado.buscar_stock_erp('REP-A', false) where producto_id = 'REP-A' and almacen = 'SEDE1'",
        )
      ).rows[0].e,
    );
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista)
      values ('REP-A','Repuesto A','Categoría','Prueba','','UND','almacenable',true,2.25),
        ('REP-B','Repuesto B','Categoría','Prueba','','UND','almacenable',true,1.00);
      insert into public.existencias values ('ST-1','REP-A','SEDE1',6),('ST-2','REP-B','SEDE1',1);
      insert into public.clientes (id,nombre,documento,activo) values ('${cliente}','Cliente Ficticio','12345678',true);
    `);

    await usar("caja");
    await assert.rejects(
      suspender(s1, [item("REP-A", "2")]),
      /Acceso denegado/,
    );

    await usar("vendedor");
    await assert.rejects(suspender(s1, []), /entre 1 y 20/);
    await assert.rejects(suspender(s1, [item("REP-A", "0")]), /mayor que cero/);
    await assert.rejects(
      suspender(s1, [item("NO-EXISTE", "1")]),
      /ya no está disponible/,
    );
    await assert.rejects(
      suspender(s1, [item("REP-A", "1"), item("REP-A", "2")]),
      /una sola línea/,
    );
    await suspender(s1, [item("REP-A", "2"), item("REP-B", "1", "1.00")]);
    await suspender(s1, [item("REP-A", "2"), item("REP-B", "1", "1.00")]);
    await suspender(s2, [item("REP-A", "1")], cliente);

    await db.exec("reset role");
    assert.equal(await stock(), 6);
    assert.equal(
      (await db.query("select id from public.ventas_taller")).rows.length,
      0,
    );
    assert.equal(
      (await db.query("select id from public.ventas_suspendidas_lineas")).rows
        .length,
      3,
    );

    // Otro vendedor no la ve ni la retoma; el admin sí.
    await usar("vendedor2");
    assert.equal(
      (await db.query("select id from public.ventas_suspendidas")).rows.length,
      0,
    );
    assert.deepEqual(
      (
        await db.query<{ r: unknown[] }>(
          "select public.listar_ventas_suspendidas_erp(null) as r",
        )
      ).rows[0].r,
      [],
    );
    await assert.rejects(
      db.query("select public.retomar_venta_suspendida($1)", [s1]),
      /no encontrada/,
    );
    await assert.rejects(
      db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
        s1,
        JSON.stringify([item("REP-A", "2")]),
      ]),
      /Solo quien suspendió/,
    );
    await usar("admin");
    const lista = (
      await db.query<{ r: { id: string; total: string; cliente: string }[] }>(
        "select public.listar_ventas_suspendidas_erp(null) as r",
      )
    ).rows[0].r;
    assert.equal(lista.length, 2);
    assert.equal(Number(lista.find((v) => v.id === s1)?.total), 5.5);

    // El precio cambió: al retomar se ve el guardado y el actual.
    await db.exec(
      "reset role; update public.productos set precio_minorista = 2.50 where legacy_id = 'REP-A'",
    );
    await usar("vendedor");
    const retomada = leerRetomada(
      (
        await db.query<{ r: unknown }>(
          "select public.retomar_venta_suspendida($1) as r",
          [s1],
        )
      ).rows[0].r,
    );
    assert.ok(retomada);
    const a = retomada.lineas.find((l) => l.producto_id === "REP-A");
    assert.deepEqual(
      [a?.precio_guardado, a?.precio, a?.existencia],
      [2.25, 2.5, 6],
    );

    // Volver a suspender crea una versión nueva sin borrar la anterior.
    await suspender(s1, [item("REP-A", "3")]);
    await db.exec("reset role");
    assert.equal(
      (
        await db.query<{ version: number }>(
          "select version from public.ventas_suspendidas where id = $1",
          [s1],
        )
      ).rows[0].version,
      2,
    );
    assert.equal(
      (await db.query("select id from public.ventas_suspendidas_lineas")).rows
        .length,
      4,
    );

    // Confirmar: la venta usa el mismo id, revalida precio y stock y queda vinculada.
    await usar("vendedor");
    await assert.rejects(
      db.query("select public.crear_venta_mostrador($1,$2,$3::jsonb)", [
        s1,
        cliente,
        JSON.stringify([item("REP-A", "3", "2.50")]),
      ]),
      /otro cliente/,
    );
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      s1,
      JSON.stringify([item("REP-A", "3", "2.50")]),
    ]);
    await db.exec("reset role");
    assert.equal(await stock(), 3);
    const convertida = (
      await db.query<{ estado: string; venta_id: string }>(
        "select estado, venta_id from public.ventas_suspendidas where id = $1",
        [s1],
      )
    ).rows[0];
    assert.deepEqual(
      [convertida.estado, convertida.venta_id],
      ["convertida", s1],
    );
    await usar("caja");
    await db.query(
      "select public.registrar_cobro_taller(gen_random_uuid(),$1,7.50,'efectivo',null)",
      [s1],
    );
    await usar("vendedor");
    await assert.rejects(
      db.query("select public.retomar_venta_suspendida($1)", [s1]),
      /ya se registró/,
    );
    await assert.rejects(
      suspender(s1, [item("REP-A", "1")]),
      /ya está registrada/,
    );

    // Anular pide motivo y no borra.
    await assert.rejects(
      db.query("select public.anular_venta_suspendida($1,'x')", [s2]),
      /motivo/,
    );
    await db.query(
      "select public.anular_venta_suspendida($1,'El cliente desistió')",
      [s2],
    );
    await assert.rejects(
      db.query("select public.anular_venta_suspendida($1,'Ya convertida')", [
        s1,
      ]),
      /anúlala desde la venta/,
    );
    await suspender(s3, [item("REP-B", "1", "1.00")]);
    await assert.rejects(
      db.query("delete from public.ventas_suspendidas"),
      /permission denied/,
    );
    await db.exec("reset role");
    const estados = await db.query<{ estado: string }>(
      "select estado from public.ventas_suspendidas order by estado",
    );
    assert.deepEqual(
      estados.rows.map((f) => f.estado),
      ["anulada", "convertida", "suspendida"],
    );
    assert.ok(
      (
        await db.query(
          "select 1 from public.auditoria where tabla = 'ventas_suspendidas'",
        )
      ).rows.length > 0,
    );
  } finally {
    await db.close();
  }
});

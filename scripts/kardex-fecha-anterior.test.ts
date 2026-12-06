import assert from "node:assert/strict";
import { test } from "node:test";
import { aprobarCompra, baseKardex, comprar, uuid } from "./kardex-fixture.ts";

test("una compra con fecha anterior recalcula los costos posteriores y queda auditada", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista)
      values ('KF-1','Faja de distribución','Motor','Prueba','','UND','almacenable',true,80);
    `);
    await usar("admin");
    await comprar(db, uuid(0x501), [
      { producto: "KF-1", almacen: "principal", cantidad: "10", costo: "10" },
    ]);
    const venta = uuid(0x502);
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      venta,
      JSON.stringify([
        { producto: "KF-1", almacen: "principal", cantidad: "5", precio: "80" },
      ]),
    ]);

    // Segunda orden: se recibe con fecha de ayer (antes de la compra y la venta de hoy).
    await usar("admin");
    const tardia = uuid(0x503);
    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      tardia,
      uuid(0x1f0),
      JSON.stringify([
        { producto: "KF-1", almacen: "principal", cantidad: "10", costo: "40" },
      ]),
    ]);
    await aprobarCompra(db, tardia);
    const ayer = (
      await db.query<{ d: string }>(
        "select ((now() at time zone 'America/Lima')::date - 1)::text as d",
      )
    ).rows[0].d;
    const recibir = (fecha: string, motivo = "Factura llegó tarde") =>
      db.query(
        "select public.recibir_compra_con_fecha_erp($1,'F001-9',null,$2,$3) as cambios",
        [tardia, fecha, motivo],
      );
    await assert.rejects(
      db.query(
        "select public.recibir_compra_con_fecha_erp($1,'F001-9',null,(now() at time zone 'America/Lima')::date,'Motivo')",
        [tardia],
      ),
      /anterior a hoy/,
    );
    await assert.rejects(recibir(ayer, "x"), /por qué/);
    await usar("vendedor");
    await assert.rejects(recibir(ayer), /Acceso denegado/);
    await usar("admin");
    const cambios = (await recibir(ayer)).rows[0] as { cambios: number };
    assert.equal(cambios.cambios, 3);
    // Reintentar la misma recepción no duplica nada.
    assert.deepEqual((await recibir(ayer)).rows, [{ cambios: 0 }]);

    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          `select tipo, costo_unitario::float as costo, saldo_cantidad::float as saldo,
             costo_promedio::float as promedio, saldo_valor::float as valor
           from public.movimientos_stock_erp where producto_id='KF-1' order by fecha, secuencia`,
        )
      ).rows,
      [
        { tipo: "compra", costo: 40, saldo: 10, promedio: 40, valor: 400 },
        { tipo: "compra", costo: 10, saldo: 20, promedio: 25, valor: 500 },
        { tipo: "venta", costo: 25, saldo: 15, promedio: 25, valor: 375 },
      ],
    );
    assert.deepEqual(
      (
        await db.query(
          "select cantidad::float as cantidad, valor::float as valor from public.saldos_stock_erp where producto_id='KF-1'",
        )
      ).rows,
      [{ cantidad: 15, valor: 375 }],
    );
    // La venta posterior sale ahora a 25: su costo cambia.
    assert.deepEqual(
      (
        await db.query(
          "select costo_unitario::float as unitario, costo_total::float as total from public.costos_venta_erp where venta_id=$1",
          [venta],
        )
      ).rows,
      [{ unitario: 25, total: 125 }],
    );
    const auditoria = (
      await db.query<{ operacion: string; n: number }>(
        "select operacion, count(*)::int as n from public.auditoria where tabla='movimientos_stock_erp' and operacion in ('FECHA','RECALCULO') group by 1 order by 1",
      )
    ).rows;
    assert.deepEqual(auditoria, [
      { operacion: "FECHA", n: 1 },
      { operacion: "RECALCULO", n: 3 },
    ]);
    assert.equal(
      (
        await db.query(
          "select 1 from public.compras_erp where id=$1 and (recibida_en at time zone 'America/Lima')::date = $2::date",
          [tardia, ayer],
        )
      ).rows.length,
      1,
    );

    await usar("admin");
    const diagnostico = (
      await db.query<{ d: Record<string, unknown> }>(
        "select public.diagnostico_inventario_erp() as d",
      )
    ).rows[0].d;
    assert.equal(diagnostico.stock_cuadra, true);
    assert.equal(diagnostico.valor_cuadra, true);
  } finally {
    await db.close();
  }
});

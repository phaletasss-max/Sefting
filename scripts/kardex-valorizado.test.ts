import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";

test("kardex valorizado: promedio ponderado móvil en compras y ventas", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista)
      values ('KX-1','Pastilla de freno','Frenos','Prueba','','UND','almacenable',true,40);
    `);
    await usar("admin");
    await comprar(db, uuid(0x101), [
      { producto: "KX-1", almacen: "principal", cantidad: "10", costo: "10" },
    ]);
    await comprar(db, uuid(0x102), [
      { producto: "KX-1", almacen: "principal", cantidad: "10", costo: "20" },
    ]);
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      uuid(0x103),
      JSON.stringify([
        { producto: "KX-1", almacen: "principal", cantidad: "5", precio: "40" },
      ]),
    ]);

    await superusuario();
    const movimientos = await db.query(
      `select tipo, tipo_sunat, variacion::float as variacion, costo_unitario::float as costo,
        costo_total::float as total, saldo_cantidad::float as saldo, costo_promedio::float as promedio,
        saldo_valor::float as valor
       from public.movimientos_stock_erp where producto_id = 'KX-1' order by fecha, secuencia`,
    );
    assert.deepEqual(movimientos.rows, [
      {
        tipo: "compra",
        tipo_sunat: "02",
        variacion: 10,
        costo: 10,
        total: 100,
        saldo: 10,
        promedio: 10,
        valor: 100,
      },
      {
        tipo: "compra",
        tipo_sunat: "02",
        variacion: 10,
        costo: 20,
        total: 200,
        saldo: 20,
        promedio: 15,
        valor: 300,
      },
      {
        tipo: "venta",
        tipo_sunat: "01",
        variacion: -5,
        costo: 15,
        total: 75,
        saldo: 15,
        promedio: 15,
        valor: 225,
      },
    ]);
    assert.deepEqual(
      (
        await db.query(
          "select cantidad::float as cantidad, costo_promedio::float as promedio, valor::float as valor from public.saldos_stock_erp where producto_id='KX-1'",
        )
      ).rows,
      [{ cantidad: 15, promedio: 15, valor: 225 }],
    );

    // Una salida que agota el saldo se lleva el valor restante: no quedan céntimos sueltos.
    const valor = await db.query<{
      costo_unitario: number;
      costo_total: number;
      saldo_cantidad: number;
      costo_promedio: number;
      saldo_valor: number;
    }>(
      "select costo_unitario::float, costo_total::float, saldo_cantidad::float, costo_promedio::float, saldo_valor::float from privado.valorizar_stock_erp(3, 10, 3.333333, -3, null)",
    );
    assert.deepEqual(valor.rows[0], {
      costo_unitario: 3.333333,
      costo_total: 10,
      saldo_cantidad: 0,
      costo_promedio: 3.333333,
      saldo_valor: 0,
    });

    // La anulación devuelve al costo con que salió la venta y no mueve el promedio.
    await usar("admin");
    await db.query(
      "select public.anular_venta_mostrador($1,'Venta registrada por error')",
      [uuid(0x103)],
    );
    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          "select tipo_sunat, costo_unitario::float as costo, saldo_cantidad::float as saldo, saldo_valor::float as valor, origen_id is not null as con_origen from public.movimientos_stock_erp where producto_id='KX-1' and tipo='devolucion'",
        )
      ).rows,
      [
        {
          tipo_sunat: "05",
          costo: 15,
          saldo: 20,
          valor: 300,
          con_origen: true,
        },
      ],
    );

    // Los usuarios no leen ni escriben el saldo valorizado directamente.
    await usar("vendedor");
    assert.equal(
      (await db.query("select * from public.saldos_stock_erp")).rows.length,
      0,
    );
    await assert.rejects(
      db.query(
        "select privado.registrar_movimiento_stock_erp('KX-1','principal',1,'ajuste',$1,1,null)",
        [uuid(0x104)],
      ),
      /permission denied/,
    );
    await usar("admin");
    assert.equal(
      (await db.query("select * from public.saldos_stock_erp")).rows.length,
      1,
    );
  } finally {
    await db.close();
  }
});

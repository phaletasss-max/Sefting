import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";

const columnas = `costo_unitario::float, costo_total::float, saldo_cantidad::float,
  costo_promedio::float, saldo_valor::float, ajuste_valor::float`;

test("costo promedio: la entrada sobre saldo cero o negativo entra a su costo y la diferencia va a ajuste_valor", async () => {
  const { db } = await baseKardex();
  // (cantidad, valor, promedio, variación, costo) → movimiento valorizado.
  const valorizar = async (...args: number[]) =>
    (
      await db.query(
        `select ${columnas} from privado.valorizar_stock_erp($1,$2,$3,$4,$5)`,
        args,
      )
    ).rows[0];
  try {
    // −10 (−50 a S/ 5) y entran 11 a S/ 10: 1 unidad a S/ 10, no a S/ 60.
    assert.deepEqual(await valorizar(-10, -50, 5, 11, 10), {
      costo_unitario: 10,
      costo_total: 110,
      saldo_cantidad: 1,
      costo_promedio: 10,
      saldo_valor: 10,
      ajuste_valor: 50,
    });
    // Caso A: −2 (−160 a S/ 80) y entran 10 a S/ 100: promedio 100 (antes 105).
    assert.deepEqual(await valorizar(-2, -160, 80, 10, 100), {
      costo_unitario: 100,
      costo_total: 1000,
      saldo_cantidad: 8,
      costo_promedio: 100,
      saldo_valor: 800,
      ajuste_valor: 40,
    });
    // Caso B: −10 (−1000) y entran 11 a S/ 80: promedio 80 (antes −120 y la restricción fallaba).
    assert.deepEqual(await valorizar(-10, -1000, 100, 11, 80), {
      costo_unitario: 80,
      costo_total: 880,
      saldo_cantidad: 1,
      costo_promedio: 80,
      saldo_valor: 80,
      ajuste_valor: -200,
    });
    // Si la entrada no cubre el negativo, el saldo queda sin valor y todo va a ajuste_valor.
    assert.deepEqual(await valorizar(-10, -1000, 100, 4, 80), {
      costo_unitario: 80,
      costo_total: 320,
      saldo_cantidad: -6,
      costo_promedio: 80,
      saldo_valor: 0,
      ajuste_valor: -680,
    });
    // Desde cero: el promedio es el costo de la entrada, sin ajuste.
    assert.deepEqual(await valorizar(0, 0, 0, 4, 7.5), {
      costo_unitario: 7.5,
      costo_total: 30,
      saldo_cantidad: 4,
      costo_promedio: 7.5,
      saldo_valor: 30,
      ajuste_valor: 0,
    });
    // Saldo positivo: promedio ponderado de siempre, (50 + 80) / 20, sin ajuste.
    assert.deepEqual(await valorizar(10, 50, 5, 10, 8), {
      costo_unitario: 8,
      costo_total: 80,
      saldo_cantidad: 20,
      costo_promedio: 6.5,
      saldo_valor: 130,
      ajuste_valor: 0,
    });
    // Las salidas no cambian.
    assert.deepEqual(await valorizar(1, 80, 80, -3, 0), {
      costo_unitario: 80,
      costo_total: 240,
      saldo_cantidad: -2,
      costo_promedio: 80,
      saldo_valor: -160,
      ajuste_valor: 0,
    });
  } finally {
    await db.close();
  }
});

test("costo promedio por el kardex: la compra que cubre un saldo negativo se recibe, se recalcula igual y el valor cuadra", async () => {
  const { db, usar, superusuario } = await baseKardex();
  const saldo = async (producto: string) =>
    (
      await db.query(
        "select cantidad::float as cantidad, costo_promedio::float as promedio, valor::float as valor from public.saldos_stock_erp where producto_id=$1 and almacen='ALM01'",
        [producto],
      )
    ).rows[0];
  const compra = async (producto: string) =>
    (
      await db.query(
        `select ${columnas} from public.movimientos_stock_erp where producto_id = $1 and tipo = 'compra'`,
        [producto],
      )
    ).rows;
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista,permite_negativo)
      values ('CA-1','Trapo ficticio','Insumos','Prueba','','UND','almacenable',true,80,120,true),
        ('CB-1','Guante ficticio','Insumos','Prueba','','UND','almacenable',true,100,150,true),
        ('CP-1','Filtro ficticio','Filtros','Prueba','','UND','almacenable',true,5,9,false);
      insert into public.existencias values ('CA-E1','CA-1','ALM01',1),('CB-E1','CB-1','ALM01',1),('CP-E1','CP-1','ALM01',10);
    `);
    // Ventas que dejan CA-1 en −2 (−160) y CB-1 en −10 (−1000).
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      uuid(0xc01),
      JSON.stringify([
        { producto: "CA-1", almacen: "ALM01", cantidad: "3", precio: "120" },
        { producto: "CB-1", almacen: "ALM01", cantidad: "11", precio: "150" },
      ]),
    ]);
    await superusuario();
    assert.deepEqual(await saldo("CA-1"), {
      cantidad: -2,
      promedio: 80,
      valor: -160,
    });
    assert.deepEqual(await saldo("CB-1"), {
      cantidad: -10,
      promedio: 100,
      valor: -1000,
    });

    await usar("admin");
    await comprar(db, uuid(0xc02), [
      { producto: "CA-1", almacen: "ALM01", cantidad: "10", costo: "100" },
    ]);
    // Caso B: antes la recepción fallaba por costo_promedio negativo.
    await comprar(db, uuid(0xc03), [
      { producto: "CB-1", almacen: "ALM01", cantidad: "11", costo: "80" },
    ]);
    // Caso normal con saldo positivo: 10 a S/ 5 y entran 10 a S/ 8.
    await comprar(db, uuid(0xc04), [
      { producto: "CP-1", almacen: "ALM01", cantidad: "10", costo: "8" },
    ]);
    const diagnostico = (
      await db.query<{ d: { valor_cuadra: boolean } }>(
        "select public.diagnostico_inventario_erp() as d",
      )
    ).rows[0].d;
    assert.equal(diagnostico.valor_cuadra, true);

    await superusuario();
    const esperado = {
      "CA-1": { cantidad: 8, promedio: 100, valor: 800 },
      "CB-1": { cantidad: 1, promedio: 80, valor: 80 },
      "CP-1": { cantidad: 20, promedio: 6.5, valor: 130 },
    };
    for (const [producto, fila] of Object.entries(esperado))
      assert.deepEqual(await saldo(producto), fila, producto);
    assert.deepEqual(await compra("CA-1"), [
      {
        costo_unitario: 100,
        costo_total: 1000,
        saldo_cantidad: 8,
        costo_promedio: 100,
        saldo_valor: 800,
        ajuste_valor: 40,
      },
    ]);
    assert.deepEqual(await compra("CB-1"), [
      {
        costo_unitario: 80,
        costo_total: 880,
        saldo_cantidad: 1,
        costo_promedio: 80,
        saldo_valor: 80,
        ajuste_valor: -200,
      },
    ]);
    assert.deepEqual(await compra("CP-1"), [
      {
        costo_unitario: 8,
        costo_total: 80,
        saldo_cantidad: 20,
        costo_promedio: 6.5,
        saldo_valor: 130,
        ajuste_valor: 0,
      },
    ]);

    // Recalcular el kardex completo aplica la misma regla: no cambia ningún movimiento ni saldo.
    for (const producto of Object.keys(esperado)) {
      const cambios = await db.query(
        "select * from privado.recalcular_kardex_erp($1,'ALM01','-infinity',true)",
        [producto],
      );
      assert.equal(cambios.rows.length, 0, producto);
      assert.deepEqual(
        await saldo(producto),
        esperado[producto as keyof typeof esperado],
      );
    }
    // Y si un movimiento quedó con otro ajuste, el recálculo lo corrige.
    await db.exec(
      "update public.movimientos_stock_erp set ajuste_valor = 0, saldo_valor = 0 where producto_id = 'CB-1' and tipo = 'compra'",
    );
    const corregidos = await db.query<{ despues: { ajuste_valor: number } }>(
      "select despues from privado.recalcular_kardex_erp('CB-1','ALM01','-infinity',true)",
    );
    assert.deepEqual(
      corregidos.rows.map((f) => Number(f.despues.ajuste_valor)),
      [-200],
    );
    assert.deepEqual(await saldo("CB-1"), esperado["CB-1"]);
  } finally {
    await db.close();
  }
});

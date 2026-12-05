import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";

test("inventario valorizado a una fecha cuadra con el kardex", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('IV-1','Disco de freno','Frenos','Prueba','','UND','almacenable',true,30,60),
        ('IV-2','Líquido de frenos','Frenos','Prueba','','UND','almacenable',true,12,20);
      insert into public.existencias values ('IV-E1','IV-1','ALM01',2),('IV-E2','IV-2','ALM01',5);
    `);
    await usar("admin");
    await comprar(db, uuid(0x901), [
      { producto: "IV-1", almacen: "ALM01", cantidad: "2", costo: "40" },
    ]);
    // Saldo inicial en octubre, compra en noviembre.
    await superusuario();
    await db.exec(`
      update public.movimientos_stock_erp set fecha = '2026-10-10 10:00-05' where tipo = 'saldo_inicial';
      update public.movimientos_stock_erp set fecha = '2026-11-10 10:00-05' where tipo = 'compra';
    `);
    await usar("admin");
    const inventario = async (fecha: string) =>
      (
        await db.query<{ producto_id: string; valor: number }>(
          "select producto_id, cantidad::float as cantidad, costo_promedio::float as promedio, valor::float as valor from public.inventario_valorizado_erp($1)",
          [fecha],
        )
      ).rows;
    assert.deepEqual(await inventario("2026-10-31"), [
      { producto_id: "IV-1", cantidad: 2, promedio: 30, valor: 60 },
      { producto_id: "IV-2", cantidad: 5, promedio: 12, valor: 60 },
    ]);
    const noviembre = await inventario("2026-11-30");
    assert.deepEqual(noviembre[0], {
      producto_id: "IV-1",
      cantidad: 4,
      promedio: 35,
      valor: 140,
    });
    // El total coincide con el saldo final del kardex a la misma fecha.
    const kardex = (
      await db.query<{ valor: number }>(
        "select saldo_valor::float as valor from public.kardex_valorizado_erp('IV-1','ALM01','2026-11-01','2026-11-30') where fila='final'",
      )
    ).rows[0].valor;
    assert.equal(noviembre[0].valor, kardex);
    const diagnostico = (
      await db.query<{ d: Record<string, unknown> }>(
        "select public.diagnostico_inventario_erp() as d",
      )
    ).rows[0].d;
    assert.equal(diagnostico.inventario_cuadra, true);
    assert.equal(Number(diagnostico.inventario_valor), 200);
    await assert.rejects(inventario("2999-01-01"), /no sea futura/);
    await usar("caja");
    await assert.rejects(inventario("2026-11-30"), /Acceso denegado/);
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { aprobarCompra, baseKardex, comprar, uuid } from "./kardex-fixture.ts";
import {
  diaKardex,
  hojaKardex,
  leerKardex,
  periodoKardex,
} from "../src/lib/sistema/kardex.ts";

test("periodo del kardex: mes de Lima por defecto y rango validado", () => {
  // 1 de diciembre a las 02:00 UTC todavía es 30 de noviembre en Lima.
  assert.deepEqual(
    periodoKardex(undefined, undefined, new Date("2026-12-01T02:00:00Z")),
    { desde: "2026-11-01", hasta: "2026-11-30", valido: true },
  );
  assert.equal(periodoKardex("2026-11-30", "2026-11-01").valido, false);
  assert.equal(periodoKardex("2000-01-01", "2026-11-01").valido, false);
  assert.equal(diaKardex("2026-11-05"), "05/11/2026");
});

test("kardex valorizado por periodo: saldo inicial, movimientos con documento y saldo final", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('KQ-1','Amortiguador','Suspensión','Prueba','','UND','almacenable',true,50,120);
      insert into public.existencias values ('KQ-E1','KQ-1','ALM01',2);
    `);
    await usar("admin");
    // Primera compra con la factura del proveedor como referencia.
    await db.query(
      "select public.crear_proveedor_erp($1,'Proveedor de prueba',null,null)",
      [uuid(0x1f0)],
    );
    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      uuid(0x401),
      uuid(0x1f0),
      JSON.stringify([
        { producto: "KQ-1", almacen: "ALM01", cantidad: "2", costo: "70" },
      ]),
    ]);
    await aprobarCompra(db, uuid(0x401));
    await db.query("select public.recibir_compra_erp($1,'F001-77',null)", [
      uuid(0x401),
    ]);
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      uuid(0x402),
      JSON.stringify([
        { producto: "KQ-1", almacen: "ALM01", cantidad: "1", precio: "120" },
      ]),
    ]);
    await usar("admin");
    await comprar(db, uuid(0x403), [
      { producto: "KQ-1", almacen: "ALM01", cantidad: "1", costo: "90" },
    ]);

    // Fechas del kardex: octubre (saldo inicial y compra) y noviembre (venta y compra).
    await superusuario();
    await db.exec(`
      update public.movimientos_stock_erp m set fecha = f.fecha::timestamptz
      from (values (1, '2026-10-05 09:00-05'), (2, '2026-10-20 09:00-05'),
        (3, '2026-11-03 09:00-05'), (4, '2026-11-15 09:00-05')) f(n, fecha),
        (select id, row_number() over (order by secuencia) as n from public.movimientos_stock_erp
          where producto_id = 'KQ-1') o
      where o.id = m.id and o.n = f.n;
    `);

    await usar("admin");
    const consultar = async (desde: string, hasta: string) =>
      leerKardex(
        (
          await db.query(
            "select * from public.kardex_valorizado_erp('KQ-1','ALM01',$1,$2) order by orden",
            [desde, hasta],
          )
        ).rows,
      );
    const noviembre = await consultar("2026-11-01", "2026-11-30");
    assert.ok(noviembre);
    assert.deepEqual(
      noviembre.map((f) => [
        f.fila,
        f.tipo_sunat,
        f.documento,
        f.entrada,
        f.salida,
        f.costo_unitario,
        f.saldo_cantidad,
        f.costo_promedio,
        f.saldo_valor,
      ]),
      [
        // Saldo inicial del periodo: 2 u a S/ 50 + 2 u a S/ 70 = 4 u por S/ 240.
        ["inicial", null, null, null, null, null, 4, 60, 240],
        ["movimiento", "01", "NV01-000001", null, 1, 60, 3, 60, 180],
        ["movimiento", "02", "OC-2", 1, null, 90, 4, 67.5, 270],
        ["final", null, null, null, null, null, 4, 67.5, 270],
      ],
    );
    const octubre = await consultar("2026-10-01", "2026-10-31");
    assert.deepEqual(
      octubre?.map((f) => [f.fila, f.documento, f.saldo_valor]),
      [
        ["inicial", null, 0],
        ["movimiento", "Saldo importado", 100],
        ["movimiento", "OC-1 · F001-77", 240],
        ["final", null, 240],
      ],
    );
    const compra = octubre?.find((f) => f.tipo === "compra");
    assert.deepEqual(
      [
        compra?.documento_tipo,
        compra?.documento_serie,
        compra?.documento_numero,
      ],
      ["01", "F001", "77"],
    );
    // Un periodo sin movimientos arrastra el saldo.
    assert.deepEqual(
      (await consultar("2026-12-01", "2026-12-31"))?.map((f) => [
        f.fila,
        f.saldo_valor,
      ]),
      [
        ["inicial", 270],
        ["final", 270],
      ],
    );

    const hoja = hojaKardex(noviembre, {
      producto: "Amortiguador",
      almacen: "ALM01",
      desde: "01/11/2026",
      hasta: "30/11/2026",
    });
    assert.equal(hoja.filas[0][1], "Tipo de operación (Tabla 12)");
    assert.deepEqual(hoja.filas[2].slice(0, 2), ["03/11/2026", "01 · Venta"]);
    assert.equal(hoja.filas[4][12], 270);

    await assert.rejects(
      consultar("2026-11-30", "2026-11-01"),
      /fecha inicial debe ser anterior/,
    );
    await assert.rejects(
      db.query(
        "select * from public.kardex_valorizado_erp('NO-EXISTE','ALM01','2026-11-01','2026-11-30')",
      ),
      /Elige un repuesto/,
    );
    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        consultar("2026-11-01", "2026-11-30"),
        /Acceso denegado/,
      );
    }
  } finally {
    await db.close();
  }
});

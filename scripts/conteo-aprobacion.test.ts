import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";

test("aprobar un conteo deja el stock igual a lo contado con ajustes 28 al promedio", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('CA-1','Faja de distribución','Motor','Prueba','','UND','almacenable',true,50,90),
        ('CA-2','Refrigerante','Lubricantes','Prueba','','GLN','almacenable',true,20,35),
        ('CA-3','Foco H4','Eléctrico','Prueba','','UND','almacenable',true,6,12);
    `);
    await usar("admin");
    await comprar(db, uuid(0xa01), [
      { producto: "CA-1", almacen: "principal", cantidad: "4", costo: "50" },
      { producto: "CA-2", almacen: "principal", cantidad: "6", costo: "20" },
      { producto: "CA-3", almacen: "principal", cantidad: "10", costo: "6" },
    ]);
    const conteo = uuid(0xa10);
    await usar("vendedor");
    await db.query(
      "select public.abrir_conteo_erp($1,'principal',null,'Inventario anual')",
      [conteo],
    );
    for (const [codigo, cantidad] of [
      ["CA-1", "3"],
      ["CA-2", "7.5"],
      ["CA-3", "10"],
    ])
      await db.query("select public.registrar_conteo_erp($1,$2,$3,false)", [
        conteo,
        codigo,
        cantidad,
      ]);
    const aprobar = () =>
      db.query<{ n: number }>("select public.aprobar_conteo_erp($1) n", [
        conteo,
      ]);
    await usar("admin");
    await assert.rejects(aprobar(), /Cierra la captura/);
    await usar("vendedor");
    await db.query("select public.cerrar_conteo_erp($1,false)", [conteo]);
    await assert.rejects(aprobar(), /Acceso denegado/);

    await usar("admin");
    assert.equal((await aprobar()).rows[0].n, 2);
    // Aprobar otra vez no duplica los ajustes.
    assert.equal((await aprobar()).rows[0].n, 2);
    await assert.rejects(
      db.query("select public.anular_conteo_erp($1,'Tarde')", [conteo]),
      /ya se aprobó/,
    );

    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          "select producto_id, cantidad::float cantidad from public.saldos_stock_erp where almacen='principal' order by 1",
        )
      ).rows,
      [
        { producto_id: "CA-1", cantidad: 3 },
        { producto_id: "CA-2", cantidad: 7.5 },
        { producto_id: "CA-3", cantidad: 10 },
      ],
    );
    assert.deepEqual(
      (
        await db.query(
          `select producto_id, tipo_sunat, variacion::float variacion, costo_unitario::float costo
           from public.movimientos_stock_erp where tipo='conteo' order by producto_id`,
        )
      ).rows,
      [
        { producto_id: "CA-1", tipo_sunat: "28", variacion: -1, costo: 50 },
        { producto_id: "CA-2", tipo_sunat: "28", variacion: 1.5, costo: 20 },
      ],
    );

    // El kardex muestra el ajuste con el número de conteo.
    await usar("admin");
    const kardex = (
      await db.query<{ tipo_sunat: string; documento: string }>(
        `select tipo_sunat, documento from public.kardex_valorizado_erp('CA-1','principal',current_date - 1,current_date)
         where fila = 'movimiento' order by orden`,
      )
    ).rows;
    assert.equal(kardex.at(-1)?.tipo_sunat, "28");
    assert.match(kardex.at(-1)?.documento ?? "", /^Conteo CI-\d+$/);
  } finally {
    await db.close();
  }
});

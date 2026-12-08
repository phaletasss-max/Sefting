import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, uuid } from "./kardex-fixture.ts";

test("sin stock negativo: la venta sin saldo se rechaza con el detalle, salvo la excepción del producto", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista,permite_negativo)
      values ('SN-1','Refrigerante','Lubricantes','Prueba','','UND','almacenable',true,10,20,false),
        ('SN-2','Trapo industrial','Insumos','Prueba','','UND','almacenable',true,1,2,true);
      insert into public.existencias values ('SN-E1','SN-1','ALM01',2),('SN-E2','SN-2','ALM01',1);
    `);
    const vender = (
      id: number,
      producto: string,
      cantidad: string,
      precio: string,
    ) =>
      db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
        uuid(id),
        JSON.stringify([{ producto, almacen: "ALM01", cantidad, precio }]),
      ]);
    await usar("vendedor");
    await assert.rejects(
      vender(0x701, "SN-1", "3", "20"),
      /Stock insuficiente de Refrigerante en ALM01: hay 2/,
    );
    await vender(0x702, "SN-1", "2", "20");
    // El producto marcado como excepción admite saldo negativo.
    await vender(0x703, "SN-2", "3", "2");
    await usar("admin");
    await assert.rejects(
      db.query(
        "select public.ajustar_stock_erp($1,'SN-1','ALM01',-1,'Ajuste de prueba')",
        [uuid(0x704)],
      ),
      /Stock insuficiente de Refrigerante en ALM01: hay 0/,
    );
    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          "select producto_id, cantidad::float as cantidad from public.saldos_stock_erp order by 1",
        )
      ).rows,
      [
        { producto_id: "SN-1", cantidad: 0 },
        { producto_id: "SN-2", cantidad: -2 },
      ],
    );
  } finally {
    await db.close();
  }
});

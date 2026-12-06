import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex } from "./kardex-fixture.ts";
import {
  leerStockCritico,
  lineasSugeridas,
} from "../src/lib/sistema/stock-critico.ts";

test("la orden sugerida toma solo lo que hay que comprar, con almacén y costo de referencia", () => {
  const fila = {
    nombre: "Repuesto",
    unidad: "UND",
    ubicacion: null,
    disponible: "3",
    stock_minimo: "5",
  };
  const filas = leerStockCritico([
    {
      ...fila,
      producto_id: "A",
      stock_maximo: "20",
      sugerido: "16.66666",
      almacen: "ALM02",
      costo_referencia: "30.5",
    },
    {
      ...fila,
      producto_id: "B",
      stock_maximo: null,
      sugerido: "0",
      almacen: "ALM01",
      costo_referencia: null,
    },
  ]);
  assert.ok(filas);
  assert.deepEqual(lineasSugeridas(filas), [
    {
      producto_id: "A",
      nombre: "Repuesto",
      unidad: "UND",
      almacen: "ALM02",
      cantidad: "16.667",
      costo: "30.50",
    },
  ]);
  assert.equal(leerStockCritico([{ producto_id: 1 }]), null);
});

test("stock crítico: lista lo que está bajo el mínimo y sugiere comprar hasta el máximo", async () => {
  const { db, usar } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista,stock_minimo,stock_maximo)
      values ('SC-1','Aceite 20W50','Lubricantes','Prueba','','GLN','almacenable',true,30,50,5,20),
        ('SC-2','Bujía','Encendido','Prueba','','UND','almacenable',true,8,15,4,null),
        ('SC-3','Filtro','Filtros','Prueba','','UND','almacenable',true,9,18,2,10),
        ('SC-4','Faja','Motor','Prueba','','UND','almacenable',true,40,80,null,null);
      insert into public.existencias values ('SC-E1','SC-1','ALM01',1),('SC-E2','SC-1','ALM02',2),
        ('SC-E3','SC-2','ALM01',4),('SC-E4','SC-3','ALM01',7),('SC-E5','SC-4','ALM01',0);
    `);
    const critico = async () =>
      (
        await db.query<{ producto_id: string; costo: number | null }>(
          `select producto_id, disponible::float as disponible, sugerido::float as sugerido, almacen,
             costo_referencia::float as costo from public.stock_critico_erp()`,
        )
      ).rows;
    await usar("admin");
    assert.deepEqual(await critico(), [
      // 3 disponibles contra un mínimo de 5: sugiere 20 − 3 = 17, en el almacén con más saldo.
      {
        producto_id: "SC-1",
        disponible: 3,
        sugerido: 17,
        almacen: "ALM02",
        costo: 30,
      },
      // Sin máximo, se repone hasta el mínimo: en el mínimo exacto no sugiere comprar.
      {
        producto_id: "SC-2",
        disponible: 4,
        sugerido: 0,
        almacen: "ALM01",
        costo: 8,
      },
    ]);
    // Vendedor ve la alerta sin costos; el mecánico no tiene acceso.
    await usar("vendedor");
    assert.deepEqual(
      (await critico()).map((f) => [f.producto_id, f.costo]),
      [
        ["SC-1", null],
        ["SC-2", null],
      ],
    );
    await usar("mecanico");
    assert.deepEqual(await critico(), []);
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { opcionesCatalogo } from "../src/lib/sistema/cotizaciones-catalogo.ts";
import { prepararTaller } from "./taller-fixture.ts";

test("PT-04.3: el catálogo de la cotización conserva físico y reservado por almacén", () => {
  const [opcion] = opcionesCatalogo(
    [
      {
        id: "p1",
        nombre: "Filtro ficticio",
        unidad: "UND",
        tipo: "almacenable",
        activo: true,
        precio_minorista: 118,
        sku: null,
      },
    ],
    [
      {
        producto_id: "p1",
        almacen: "Principal",
        existencia: 1,
        fisico: 4,
        reservado: 3,
      },
    ],
  );
  assert.deepEqual(opcion.existencias, [
    { almacen: "Principal", cantidad: 1, fisico: 4, reservado: 3 },
  ]);
});

test("PT-04.3: inventario, mostrador y cotización muestran físico, reservado y disponible", async () => {
  const { db, como, filas } = await prepararTaller();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('SD-BUJIA','Bujía ficticia','Encendido','Prueba','','NIU','almacenable',true,5,11.8);
      insert into public.existencias values ('SD-E1','SD-BUJIA','ALM01',4);
    `);
    await como("vendedor");
    const cot = randomUUID();
    await db.query(
      "select public.crear_cotizacion($1,null,null,'Cliente ficticio',7,'','',$2)",
      [
        cot,
        JSON.stringify([
          {
            producto_id: "SD-BUJIA",
            tipo: "almacenable",
            descripcion: "x",
            unidad: "NIU",
            cantidad: "3",
            precio: "11.80",
            descuento: "0",
            afectacion: "gravado",
          },
        ]),
      ],
    );
    await db.query("select public.enviar_cotizacion($1)", [cot]);
    await db.query(
      "select public.aprobar_cotizacion($1,'Cliente ficticio','llamada')",
      [cot],
    );

    // Inventario: por repuesto.
    assert.deepEqual(
      await filas(
        "select producto_id, fisico::float, reservado::float, disponible::float from public.existencias_disponibles_erp('bujía',1)",
      ),
      [{ producto_id: "SD-BUJIA", fisico: 4, reservado: 3, disponible: 1 }],
    );
    // Cotización: por almacén.
    assert.deepEqual(
      await filas(
        "select producto_id, almacen, fisico::float, reservado::float, disponible::float from public.stock_disponible_erp(array['SD-BUJIA','NO-EXISTE'])",
      ),
      [
        {
          producto_id: "SD-BUJIA",
          almacen: "ALM01",
          fisico: 4,
          reservado: 3,
          disponible: 1,
        },
      ],
    );
    // Mostrador: la existencia que se ofrece es el disponible.
    assert.deepEqual(
      await filas(
        "select producto_id, existencia::float, fisico::float, reservado::float from public.buscar_productos_mostrador('SD-')",
      ),
      [{ producto_id: "SD-BUJIA", existencia: 1, fisico: 4, reservado: 3 }],
    );

    // Con todo reservado, el mostrador ya no lo ofrece.
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      randomUUID(),
      JSON.stringify([
        {
          producto: "SD-BUJIA",
          almacen: "ALM01",
          cantidad: "1",
          precio: "11.8",
        },
      ]),
    ]);
    assert.deepEqual(
      await filas(
        "select producto_id from public.buscar_productos_mostrador('SD-')",
      ),
      [],
    );

    // Solo los roles del panel comercial consultan.
    await como("mecanico");
    assert.deepEqual(
      await filas(
        "select * from public.existencias_disponibles_erp('bujía',1)",
      ),
      [],
    );
    assert.deepEqual(
      await filas(
        "select * from public.stock_disponible_erp(array['SD-BUJIA'])",
      ),
      [],
    );
  } finally {
    await db.close();
  }
});

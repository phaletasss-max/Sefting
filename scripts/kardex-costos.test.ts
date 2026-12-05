import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";

test("compras, ventas y devoluciones dejan el saldo valorizado esperado", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('KC-1','Filtro de aire','Filtros','Prueba','','UND','almacenable',true,10,30);
      insert into public.existencias values ('KC-E1','KC-1','ALM01',4);
    `);
    const saldo = async () => {
      await superusuario();
      return (
        await db.query(
          "select cantidad::float as cantidad, costo_promedio::float as promedio, valor::float as valor from public.saldos_stock_erp where producto_id='KC-1' and almacen='ALM01'",
        )
      ).rows[0];
    };
    const costos = async (venta: string) => {
      await superusuario();
      return (
        await db.query(
          `select i.tipo, c.costo_unitario::float as unitario, c.costo_total::float as total
           from public.ventas_taller_items i join public.costos_venta_erp c on c.id = i.id
           where i.venta_id = $1 order by i.orden`,
          [venta],
        )
      ).rows;
    };
    assert.deepEqual(await saldo(), { cantidad: 4, promedio: 10, valor: 40 });

    // Compra (02): entra al costo de su línea y recalcula el promedio.
    await usar("admin");
    await comprar(db, uuid(0x301), [
      { producto: "KC-1", almacen: "ALM01", cantidad: "6", costo: "20" },
    ]);
    assert.deepEqual(await saldo(), { cantidad: 10, promedio: 16, valor: 160 });

    // Venta de mostrador (01): sale al promedio y la línea guarda su costo.
    const mostrador = uuid(0x302);
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      mostrador,
      JSON.stringify([
        { producto: "KC-1", almacen: "ALM01", cantidad: "2", precio: "30" },
      ]),
    ]);
    assert.deepEqual(await saldo(), { cantidad: 8, promedio: 16, valor: 128 });
    assert.deepEqual(await costos(mostrador), [
      { tipo: "repuesto", unitario: 16, total: 32 },
    ]);

    // Venta de taller: el repuesto sale al promedio y el servicio cuesta 0.
    await usar("vendedor");
    const rpc = async (nombre: string, datos: object) =>
      (
        await db.query<{ id: string }>(
          `select public.${nombre}($1::jsonb) as id`,
          [JSON.stringify(datos)],
        )
      ).rows[0].id;
    const vehiculo = await rpc("registrar_vehiculo", {
      cliente_id: "",
      nombre: "Cliente de prueba",
      placa: "KDX-301",
      marca: "Prueba",
      modelo: "Test",
      kilometraje: 100,
    });
    const visita = await rpc("ingresar_visita", {
      vehiculo_id: vehiculo,
      kilometraje: 110,
      combustible: "1/2",
    });
    await rpc("avanzar_visita", {
      id: visita,
      estado: "cotizado",
      descripcion: "Cambio de filtro",
      subtotal: 120,
    });
    await rpc("avanzar_visita", { id: visita, estado: "aprobado" });
    const taller = (
      await db.query<{ id: string }>(
        "select public.crear_venta_taller($1,$2::jsonb) as id",
        [
          visita,
          JSON.stringify([
            {
              tipo: "servicio",
              descripcion: "Mano de obra",
              cantidad: "1",
              precio: "60.00",
            },
            {
              tipo: "repuesto",
              descripcion: "Filtro de aire",
              cantidad: "3",
              precio: "20.00",
              producto_id: "KC-1",
              almacen: "ALM01",
            },
          ]),
        ],
      )
    ).rows[0].id;
    assert.deepEqual(await saldo(), { cantidad: 5, promedio: 16, valor: 80 });
    assert.deepEqual(await costos(taller), [
      { tipo: "servicio", unitario: 0, total: 0 },
      { tipo: "repuesto", unitario: 16, total: 48 },
    ]);

    // Una compra más cara cambia el promedio; las devoluciones reingresan al costo de salida (05).
    await usar("admin");
    await comprar(db, uuid(0x303), [
      { producto: "KC-1", almacen: "ALM01", cantidad: "5", costo: "28" },
    ]);
    assert.deepEqual(await saldo(), { cantidad: 10, promedio: 22, valor: 220 });

    const cobro = uuid(0x304);
    await usar("caja");
    await db.query(
      "select public.registrar_cobro_taller($1,$2,60,'transferencia','OP-1')",
      [cobro, mostrador],
    );
    await db.query(
      "select public.devolver_venta_mostrador($1,'Cliente devolvió el filtro',$2::jsonb)",
      [mostrador, JSON.stringify({ [cobro]: "DEV-1" })],
    );
    assert.deepEqual(await saldo(), {
      cantidad: 12,
      promedio: 21,
      valor: 252,
    });

    await usar("admin");
    await db.query(
      "select public.anular_venta_mostrador($1,'Venta de taller registrada por error')",
      [taller],
    );
    assert.deepEqual(await saldo(), {
      cantidad: 15,
      promedio: 20,
      valor: 300,
    });

    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          `select tipo, tipo_sunat, variacion::float as cantidad, costo_unitario::float as costo
           from public.movimientos_stock_erp where producto_id='KC-1' order by fecha, secuencia`,
        )
      ).rows,
      [
        { tipo: "saldo_inicial", tipo_sunat: "16", cantidad: 4, costo: 10 },
        { tipo: "compra", tipo_sunat: "02", cantidad: 6, costo: 20 },
        { tipo: "venta", tipo_sunat: "01", cantidad: -2, costo: 16 },
        { tipo: "venta", tipo_sunat: "01", cantidad: -3, costo: 16 },
        { tipo: "compra", tipo_sunat: "02", cantidad: 5, costo: 28 },
        { tipo: "devolucion", tipo_sunat: "05", cantidad: 2, costo: 16 },
        { tipo: "devolucion", tipo_sunat: "05", cantidad: 3, costo: 16 },
      ],
    );
    // El kardex no admite movimientos sin costo.
    await assert.rejects(
      db.query(
        "update public.movimientos_stock_erp set costo_unitario = null where producto_id='KC-1'",
      ),
      /null value/,
    );

    await usar("admin");
    const diagnostico = (
      await db.query<{ d: Record<string, unknown> }>(
        "select public.diagnostico_inventario_erp() as d",
      )
    ).rows[0].d;
    assert.equal(diagnostico.stock_cuadra, true);
    assert.equal(diagnostico.valor_cuadra, true);
    assert.equal(diagnostico.movimientos_sin_costo, 0);
    assert.equal(diagnostico.lineas_venta_sin_costo, 0);

    // Vendedor y caja no leen costos.
    for (const rol of ["vendedor", "caja"] as const) {
      await usar(rol);
      assert.equal(
        (await db.query("select * from public.costos_venta_erp")).rows.length,
        0,
      );
      await assert.rejects(
        db.query(
          "insert into public.costos_venta_erp (id, venta_id) values ($1,$1)",
          [uuid(0x305)],
        ),
        /permission denied/,
      );
    }
  } finally {
    await db.close();
  }
});

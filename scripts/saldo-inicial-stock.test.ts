import assert from "node:assert/strict";
import { test } from "node:test";
import {
  aplicarMigraciones,
  baseKardex,
  comprar,
  uuid,
} from "./kardex-fixture.ts";

const migracion = "20261207010100_saldo_inicial_stock.sql";

test("saldo inicial: el stock mostrado no cambia y queda como suma de movimientos", async () => {
  const { db, usar, superusuario } = await baseKardex(
    "20261207010000_kardex_valorizado.sql",
  );
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('SI-1','Aceite 20W50','Lubricantes','Prueba','','GLN','almacenable',true,30,50),
        ('SI-2','Bujía','Encendido','Prueba','','UND','almacenable',true,null,12);
      insert into public.existencias values ('E-1','SI-1','ALM01',10),('E-2','SI-1','ALM02',4),('E-3','SI-2','ALM01',6);
    `);
    await usar("admin");
    await comprar(db, uuid(0x201), [
      { producto: "SI-1", almacen: "ALM01", cantidad: "10", costo: "40" },
    ]);
    await db.query("select public.ajustar_stock_erp($1,'SI-2','ALM01',-1)", [
      uuid(0x202),
    ]);
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      uuid(0x203),
      JSON.stringify([
        { producto: "SI-1", almacen: "ALM01", cantidad: "4", precio: "50" },
      ]),
    ]);

    const consultar = async () => ({
      porAlmacen: (
        await db.query(
          "select producto_id, almacen, existencia::float as existencia from public.buscar_stock_erp('SI-') order by 1,2",
        )
      ).rows,
      total: (
        await db.query(
          "select nombre, existencia::float as existencia from public.consultar_existencias_sistema('',1)",
        )
      ).rows,
      almacenes: (await db.query("select * from public.almacenes_stock_erp()"))
        .rows,
    });
    const antes = await consultar();
    assert.deepEqual(antes.total, [
      { nombre: "Aceite 20W50", existencia: 20 },
      { nombre: "Bujía", existencia: 5 },
    ]);

    await superusuario();
    await aplicarMigraciones(db, (nombre) => nombre === migracion);
    await usar("vendedor");
    assert.deepEqual(await consultar(), antes);

    await superusuario();
    // Saldo inicial al costo del maestro, antes del primer movimiento; luego la compra y la venta
    // se valorizan en orden: (10·30 + 10·40) / 20 = 35, y la venta sale a 35.
    assert.deepEqual(
      (
        await db.query(
          `select tipo, tipo_sunat, variacion::float as cantidad, costo_unitario::float as costo,
             saldo_cantidad::float as saldo, costo_promedio::float as promedio, saldo_valor::float as valor
           from public.movimientos_stock_erp where producto_id='SI-1' and almacen='ALM01' order by fecha, secuencia`,
        )
      ).rows,
      [
        {
          tipo: "saldo_inicial",
          tipo_sunat: "16",
          cantidad: 10,
          costo: 30,
          saldo: 10,
          promedio: 30,
          valor: 300,
        },
        {
          tipo: "compra",
          tipo_sunat: "02",
          cantidad: 10,
          costo: 40,
          saldo: 20,
          promedio: 35,
          valor: 700,
        },
        {
          tipo: "venta",
          tipo_sunat: "01",
          cantidad: -4,
          costo: 35,
          saldo: 16,
          promedio: 35,
          valor: 560,
        },
      ],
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
    assert.equal(diagnostico.productos_sin_costo, 1);
    assert.deepEqual(diagnostico.productos_sin_costo_muestra, [
      { id: "SI-2", nombre: "Bujía" },
    ]);
    await usar("vendedor");
    await assert.rejects(
      db.query("select public.diagnostico_inventario_erp()"),
      /Acceso denegado/,
    );

    // Una importación nueva entra como saldo inicial; la apertura con movimientos sigue protegida.
    await db.exec(`
      reset role;
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('SI-3','Filtro','Filtros','Prueba','','UND','almacenable',true,8,15);
      set role service_role;
      insert into public.existencias values ('E-4','SI-3','ALM02',5);
      update public.existencias set fisico = 7 where legacy_id = 'E-4';
    `);
    await assert.rejects(
      db.exec(
        "update public.existencias set fisico = 11 where legacy_id = 'E-1'",
      ),
      /no se puede volver a importar/,
    );
    await superusuario();
    assert.deepEqual(
      (
        await db.query(
          "select cantidad::float as cantidad, valor::float as valor from public.saldos_stock_erp where producto_id='SI-3'",
        )
      ).rows,
      [{ cantidad: 7, valor: 56 }],
    );
    await usar("vendedor");
    await assert.rejects(
      db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
        uuid(0x204),
        JSON.stringify([
          { producto: "SI-3", almacen: "ALM02", cantidad: "8", precio: "15" },
        ]),
      ]),
      /Stock insuficiente/,
    );
  } finally {
    await db.close();
  }
});

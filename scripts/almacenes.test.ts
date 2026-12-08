import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";

test("almacenes administrables: alta, edición y desactivación; el nuevo aparece en compras, ventas y ajustes", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('AL-1','Pastilla','Frenos','Prueba','','UND','almacenable',true,10,25);
      insert into public.sedes (id, nombre) values ('00000000-0000-4000-8000-0000000005e1','Sede Huancayo');
    `);
    const almacenes = async () =>
      (
        await db.query<{ id: string }>(
          "select id from public.almacenes_stock_erp()",
        )
      ).rows
        .map((f) => f.id)
        .sort();
    await usar("admin");
    assert.deepEqual(await almacenes(), ["principal"]);

    const nuevo = uuid(0x601);
    const crear = (codigo: string, nombre = "Almacén de la sede") =>
      db.query("select public.crear_almacen_erp($1,$2,$3,$4,$5)", [
        nuevo,
        codigo,
        nombre,
        "00000000-0000-4000-8000-0000000005e1",
        "00000000-0000-4000-8000-0000000001a1",
      ]);
    await assert.rejects(crear("con espacio"), /código del almacén/);
    await assert.rejects(crear("SEDE2", "x"), /nombre del almacén/);
    await crear(" sede2 ");
    await crear("SEDE2");
    await assert.rejects(crear("OTRO"), /otro almacén/);
    await assert.rejects(
      db.query(
        "select public.crear_almacen_erp($1,'PRINCIPAL','Duplicado',null,null)",
        [uuid(0x602)],
      ),
      /Ya existe un almacén/,
    );
    assert.deepEqual(await almacenes(), ["SEDE2", "principal"]);

    // Aparece en compras, ajustes y ventas.
    await comprar(db, uuid(0x603), [
      { producto: "AL-1", almacen: "SEDE2", cantidad: "4", costo: "12" },
    ]);
    await db.query(
      "select public.ajustar_stock_erp($1,'AL-1','SEDE2',-1,'Ajuste de prueba')",
      [uuid(0x604)],
    );
    await usar("vendedor");
    assert.deepEqual(
      (
        await db.query(
          "select almacen, existencia::float as existencia from public.buscar_productos_mostrador('AL-1')",
        )
      ).rows,
      [{ almacen: "SEDE2", existencia: 3 }],
    );
    await assert.rejects(
      db.query("select public.crear_almacen_erp($1,'X1','Otro',null,null)", [
        uuid(0x605),
      ]),
      /Acceso denegado/,
    );

    await usar("admin");
    await db.query(
      "select public.editar_almacen_erp($1,'Almacén Huancayo',null,null)",
      [nuevo],
    );
    assert.deepEqual(
      (
        await db.query(
          "select codigo, nombre, sede, activo, unidades::float as unidades from public.listar_almacenes_erp() where id=$1",
          [nuevo],
        )
      ).rows,
      [
        {
          codigo: "SEDE2",
          nombre: "Almacén Huancayo",
          sede: null,
          activo: true,
          unidades: 3,
        },
      ],
    );
    // Con stock no se desactiva; con saldo cero, sí, y deja de aceptar movimientos.
    const desactivar = () =>
      db.query("select public.cambiar_estado_almacen_erp($1,false)", [nuevo]);
    await assert.rejects(desactivar(), /tiene stock/);
    await db.query(
      "select public.ajustar_stock_erp($1,'AL-1','SEDE2',-3,'Ajuste de prueba')",
      [uuid(0x606)],
    );
    await desactivar();
    assert.deepEqual(await almacenes(), ["principal"]);
    await assert.rejects(
      db.query(
        "select public.ajustar_stock_erp($1,'AL-1','SEDE2',1,'Ajuste de prueba')",
        [uuid(0x607)],
      ),
      /Almacén no disponible/,
    );
    const principal = (
      await db.query<{ id: string }>(
        "select id from public.almacenes where codigo='principal'",
      )
    ).rows[0].id;
    await assert.rejects(
      db.query("select public.cambiar_estado_almacen_erp($1,false)", [
        principal,
      ]),
      /al menos un almacén activo/,
    );

    // Una importación con un almacén nuevo lo da de alta.
    await superusuario();
    await db.exec(
      "set role service_role; insert into public.existencias values ('AL-E1','AL-1','IMPORTADO',2); reset role",
    );
    assert.equal(
      (
        await db.query(
          "select 1 from public.almacenes where codigo='IMPORTADO' and activo",
        )
      ).rows.length,
      1,
    );
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int as n from public.auditoria where tabla='almacenes'",
        )
      ).rows[0].n >= 3,
      true,
    );
  } finally {
    await db.close();
  }
});

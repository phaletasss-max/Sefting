import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";

// Usuario de almacén ficticio (el fixture trae uno por cada rol original).
const almacenero = "00000000-0000-4000-8000-000000003207";

test("existencias: el rol de almacén ve físico, reservado y disponible; mecánico no ve nada", async () => {
  const { db, usar } = await baseErp();
  const filas = async (sql: string) => (await db.query(sql)).rows;
  const comoAlmacen = async () => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [almacenero, JSON.stringify({ aal: "aal1" })],
    );
  };
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('EA-BUJIA','Bujía ficticia','Encendido','Prueba','','NIU','almacenable',true,5,11.8);
      insert into public.existencias values ('EA-E1','EA-BUJIA','ALM01',4);
    `);
    await db.query("insert into auth.users (id) values ($1)", [almacenero]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Almacén de prueba','almacen',false)",
      [almacenero],
    );

    // Una cotización aprobada reserva 3 de las 4 unidades.
    await usar("vendedor");
    const cotizacion = randomUUID();
    await db.query(
      "select public.crear_cotizacion($1,null,null,'Cliente ficticio',7,'','',$2)",
      [
        cotizacion,
        JSON.stringify([
          {
            producto_id: "EA-BUJIA",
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
    await db.query("select public.enviar_cotizacion($1)", [cotizacion]);
    await db.query(
      "select public.aprobar_cotizacion($1,'Cliente ficticio','llamada')",
      [cotizacion],
    );

    const consulta =
      "select producto_id, fisico::float, reservado::float, disponible::float from public.existencias_disponibles_erp('bujía',1)";
    const esperado = [
      { producto_id: "EA-BUJIA", fisico: 4, reservado: 3, disponible: 1 },
    ];

    // Almacén ve la pantalla de Existencias como los roles comerciales.
    await comoAlmacen();
    assert.deepEqual(await filas(consulta), esperado, "almacen");
    for (const rol of ["admin", "vendedor", "caja"] as const) {
      await usar(rol);
      assert.deepEqual(await filas(consulta), esperado, rol);
    }

    // Mecánico no tiene inventario.ver: sin filas, igual que las demás lecturas de stock.
    await usar("mecanico");
    assert.deepEqual(
      await filas("select * from public.existencias_disponibles_erp('',1)"),
      [],
    );
    assert.deepEqual(
      await filas("select * from public.consultar_existencias_sistema('',1)"),
      [],
    );

    // Si el administrador le quita inventario.ver al almacén, deja de ver existencias.
    await db.exec(
      "reset role; update public.permisos_rol set permitido = false where rol = 'almacen' and accion = 'inventario.ver'",
    );
    await comoAlmacen();
    assert.deepEqual(
      await filas("select * from public.existencias_disponibles_erp('',1)"),
      [],
    );
  } finally {
    await db.close();
  }
});

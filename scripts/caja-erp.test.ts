import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("caja separa los medios de cobro, conserva el histórico y guarda el arqueo por operador", async () => {
  const db = await PGlite.create();
  const fixtureId = (n: number) =>
    `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const personas = [
    { id: fixtureId(71), rol: "caja" },
    { id: fixtureId(72), rol: "caja" },
    { id: fixtureId(73), rol: "admin" },
    { id: fixtureId(74), rol: "vendedor" },
  ];
  async function usar(indice: number, aal = "aal1") {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [personas[indice].id, JSON.stringify({ aal })],
    );
  }

  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    const directorio = "supabase/migrations";
    const migracion = "20261203000700_caja_erp.sql";
    for (const archivo of (await readdir(directorio))
      .filter((nombre) => nombre.endsWith(".sql") && nombre < migracion)
      .sort()) {
      await db.exec(await readFile(`${directorio}/${archivo}`, "utf8"));
    }
    for (const { id, rol } of personas) {
      await db.query("insert into auth.users (id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Usuario de prueba',$2,false)",
        [id, rol],
      );
    }
    await usar(3);
    const vehiculo = await db.query<{ id: string }>(
      "select public.registrar_vehiculo($1::jsonb) as id",
      [
        JSON.stringify({
          nombre: "Cliente de prueba",
          placa: "TST-700",
          marca: "Prueba",
          modelo: "Prueba",
          kilometraje: 0,
        }),
      ],
    );
    const visita = await db.query<{ id: string }>(
      "select public.ingresar_visita($1::jsonb) as id",
      [
        JSON.stringify({
          vehiculo_id: vehiculo.rows[0].id,
          kilometraje: 0,
          combustible: "1/2",
        }),
      ],
    );
    const pVisita = visita.rows[0].id;
    await db.query("select public.avanzar_visita($1::jsonb)", [
      JSON.stringify({
        id: pVisita,
        estado: "cotizado",
        descripcion: "Servicio de prueba",
        subtotal: 100,
      }),
    ]);
    await db.query("select public.avanzar_visita($1::jsonb)", [
      JSON.stringify({ id: pVisita, estado: "aprobado" }),
    ]);
    const venta = await db.query<{ id: string }>(
      "select public.crear_venta_taller($1,$2::jsonb) as id",
      [
        pVisita,
        JSON.stringify([
          {
            tipo: "servicio",
            descripcion: "Servicio de prueba",
            cantidad: "1",
            precio: "100.00",
          },
        ]),
      ],
    );
    const cobrar = (id: number, importe: number, medio: string) =>
      db.query("select public.registrar_cobro_taller($1,$2,$3,$4,null)", [
        fixtureId(id),
        venta.rows[0].id,
        importe,
        medio,
      ]);

    await usar(0);
    await cobrar(75, 5, "efectivo");
    await db.exec("reset role");
    await db.exec(await readFile(`${directorio}/${migracion}`, "utf8"));

    const turno = fixtureId(80);
    const otroTurno = fixtureId(81);
    const abrir = (id: string, monto: number) =>
      db.query("select public.abrir_turno_caja($1,$2) as id", [id, monto]);
    const movimiento = (id: number, tipo: string, monto: number) =>
      db.query(
        "select public.registrar_movimiento_caja($1,$2,$3,$4,'Movimiento de prueba') as id",
        [fixtureId(id), turno, tipo, monto],
      );
    const cerrar = (id: string, monto: number) =>
      db.query("select public.cerrar_turno_caja($1,$2) as id", [id, monto]);

    await usar(0);
    assert.deepEqual((await abrir(turno, 30)).rows, [{ id: turno }]);
    assert.deepEqual((await abrir(turno, 30)).rows, [{ id: turno }]);
    await assert.rejects(abrir(fixtureId(82), 20), /turno abierto/);
    await cobrar(76, 20, "efectivo");
    await cobrar(77, 15, "transferencia");
    await cobrar(76, 20, "efectivo");
    await movimiento(90, "ingreso", 10);
    await movimiento(91, "retiro", 5);
    await movimiento(91, "retiro", 5);
    await assert.rejects(movimiento(92, "retiro", 55.01), /excede el efectivo/);

    const resumen =
      "select cobros_efectivo::text, cobros_otros_medios::text, efectivo_esperado::text, efectivo_contado::text, diferencia::text, cantidad_cobros::int, cantidad_movimientos::int from public.resumen_turnos_caja where id=$1";
    const esperado = {
      cobros_efectivo: "20.00",
      cobros_otros_medios: "15.00",
      efectivo_esperado: "55.00",
      efectivo_contado: null,
      diferencia: null,
      cantidad_cobros: 2,
      cantidad_movimientos: 2,
    };
    assert.deepEqual((await db.query(resumen, [turno])).rows, [esperado]);

    await usar(1);
    await abrir(otroTurno, 0);
    assert.equal((await db.query(resumen, [turno])).rows.length, 0);
    assert.equal(
      (await db.query("select * from public.caja_movimientos")).rows.length,
      0,
    );
    await assert.rejects(cerrar(turno, 52), /Acceso denegado/);
    await assert.rejects(movimiento(93, "ingreso", 1), /Acceso denegado/);
    await cobrar(78, 10, "tarjeta");
    assert.deepEqual(
      (
        await db.query(
          "select turno_caja_id from public.ventas_taller_cobros where id=$1 or id=$2 order by id",
          [fixtureId(75), fixtureId(78)],
        )
      ).rows,
      [{ turno_caja_id: null }, { turno_caja_id: otroTurno }],
    );

    await usar(2);
    await assert.rejects(cerrar(turno, 52), /Acceso denegado/);
    await usar(2, "aal2");
    assert.equal(
      (await db.query("select id from public.resumen_turnos_caja")).rows.length,
      2,
    );
    await cerrar(turno, 52);
    await cerrar(turno, 52);
    await assert.rejects(cerrar(turno, 51), /turno ya está cerrado/);
    assert.deepEqual((await db.query(resumen, [turno])).rows, [
      { ...esperado, efectivo_contado: "52.00", diferencia: "-3.00" },
    ]);

    await usar(0);
    await assert.rejects(movimiento(93, "ingreso", 1), /turno ya está cerrado/);
    await cobrar(79, 1, "efectivo");
    assert.deepEqual(
      (
        await db.query(
          "select turno_caja_id from public.ventas_taller_cobros where id=$1",
          [fixtureId(79)],
        )
      ).rows,
      [{ turno_caja_id: null }],
    );
    await assert.rejects(
      db.query(
        "update public.caja_turnos set efectivo_contado=55 where id=$1",
        [turno],
      ),
      /permission denied/,
    );
    await usar(3);
    assert.equal(
      (await db.query("select id from public.resumen_turnos_caja")).rows.length,
      0,
    );
    await assert.rejects(abrir(fixtureId(83), 0), /Acceso denegado/);
  } finally {
    await db.close();
  }
});

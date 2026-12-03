import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("programa mantenimientos desde la ficha y conserva el vínculo de visitas entregadas", async () => {
  const db = await PGlite.create();
  try {
    const vendedor = "00000000-0000-4000-8000-000000000021";
    const caja = "00000000-0000-4000-8000-000000000022";
    const cliente = "00000000-0000-4000-8000-000000000023";
    const vehiculo = "00000000-0000-4000-8000-000000000024";
    const visita = "00000000-0000-4000-8000-000000000025";
    const otroVehiculo = "00000000-0000-4000-8000-000000000026";

    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const filename of [
      "20261201005118_solicitudes_cita.sql",
      "20261201005120_catalogo_empresa.sql",
      "20261202040628_0_sistema_acceso.sql",
      "20261202040630_0_taller.sql",
      "20261202040631_0_mantenimientos.sql",
      "20261203000200_mantenimiento_desde_vehiculo.sql",
    ]) {
      await db.exec(await readFile(`supabase/migrations/${filename}`, "utf8"));
    }
    await db.query("insert into auth.users(id) values ($1), ($2)", [
      vendedor,
      caja,
    ]);
    await db.query(
      "insert into public.perfiles(id, nombre, rol, debe_cambiar_password) values ($1, 'Vendedor de prueba', 'vendedor', false), ($2, 'Caja de prueba', 'caja', false)",
      [vendedor, caja],
    );
    await db.query(
      "insert into public.clientes(id, nombre) values ($1, 'Propietario de prueba')",
      [cliente],
    );
    await db.query(
      "insert into public.vehiculos(id, cliente_id, placa, marca, modelo, kilometraje) values ($1, $2, 'AAA012', 'Prueba', 'Prueba', 100), ($3, $2, 'BBB013', 'Prueba', 'Prueba', 100)",
      [vehiculo, cliente, otroVehiculo],
    );
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
      vendedor,
    ]);

    const schedule =
      "select public.programar_mantenimiento_vehiculo($1,$2,'Cambio de aceite',$3,$4) as id";
    await assert.rejects(
      db.query(schedule, [vehiculo, null, 100, null]),
      /debe ser posterior/,
    );
    await assert.rejects(
      db.query(schedule, [vehiculo, null, null, "2000-01-01"]),
      /debe ser posterior/,
    );
    const created = await db.query<{ id: string }>(schedule, [
      vehiculo,
      null,
      5000,
      null,
    ]);
    const record = created.rows[0].id;
    assert.deepEqual(
      (
        await db.query(
          "select visita_id, cliente_id, operador_id, estado from public.mantenimientos where id = $1",
          [record],
        )
      ).rows,
      [
        {
          visita_id: null,
          cliente_id: cliente,
          operador_id: vendedor,
          estado: "programado",
        },
      ],
    );
    assert.deepEqual(
      (await db.query("select id from public.visitas")).rows,
      [],
    );

    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
      caja,
    ]);
    assert.equal(
      (await db.query("select id from public.mantenimientos")).rows.length,
      1,
    );
    await assert.rejects(
      db.query(schedule, [vehiculo, null, 5000, null]),
      /no autorizada/,
    );
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
      vendedor,
    ]);
    await db.query("select public.resolver_mantenimiento($1, 'atendido')", [
      record,
    ]);
    assert.deepEqual(
      (
        await db.query(
          "select estado from public.mantenimientos where id = $1",
          [record],
        )
      ).rows,
      [{ estado: "atendido" }],
    );

    await db.exec("reset role");
    await db.query(
      "insert into public.visitas(id, vehiculo_id, cliente_id, estado, salida, kilometraje, operador_id) values ($1, $2, $3, 'entregado', now(), 100, $4)",
      [visita, vehiculo, cliente, vendedor],
    );
    await db.exec("set role authenticated");
    await assert.rejects(
      db.query(schedule, [vehiculo, null, 5000, null]),
      /Selecciona una visita entregada/,
    );
    await assert.rejects(
      db.query(schedule, [otroVehiculo, visita, 5000, null]),
      /Visita entregada no disponible/,
    );
    const linked = await db.query<{ id: string }>(
      "select public.programar_mantenimiento($1,'Afinamiento',5000,null) as id",
      [visita],
    );
    assert.deepEqual(
      (
        await db.query(
          "select visita_id from public.mantenimientos where id = $1",
          [linked.rows[0].id],
        )
      ).rows,
      [{ visita_id: visita }],
    );
  } finally {
    await db.close();
  }
});

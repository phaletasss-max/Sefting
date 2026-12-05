import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, prepararTaller } from "./taller-fixture.ts";

test("PT-22.1: la orden tiene tareas con tiempo estándar", async () => {
  const { db, como, uno, filas, ingresar, enReparacion, orden } =
    await prepararTaller();
  const agregar = (
    ot: string,
    descripcion: string | null,
    producto: string | null,
    mecanico: string | null,
    minutos: number | null,
  ) =>
    uno<string>("select public.agregar_tarea_ot($1,$2,$3,$4,$5)::text as r", [
      ot,
      descripcion,
      producto,
      mecanico,
      minutos,
    ]);
  try {
    await db.exec(`
      insert into public.productos (legacy_id, nombre, categoria, marca, descripcion, unidad, tipo, activo, precio_minorista) values
        ('SERV-ALIN', 'Alineamiento ficticio', 'Taller', '', '', 'SERV', 'servicio', true, 50),
        ('SERV-BAJA', 'Servicio dado de baja', 'Taller', '', '', 'SERV', 'servicio', false, 50),
        ('REP-FILTRO', 'Filtro ficticio', 'Repuestos', '', '', 'UND', 'almacenable', true, 20);
    `);
    // Tiempo estándar del catálogo: solo administración y solo servicios.
    await como("vendedor");
    await assert.rejects(
      db.query("select public.fijar_tiempo_estandar('SERV-ALIN',45)"),
      /Solo administración/,
    );
    await como("admin");
    await assert.rejects(
      db.query("select public.fijar_tiempo_estandar('REP-FILTRO',45)"),
      /Elige un servicio/,
    );
    await assert.rejects(
      db.query("select public.fijar_tiempo_estandar('SERV-ALIN',0)"),
      /1 a 6000/,
    );
    await db.query("select public.fijar_tiempo_estandar('SERV-ALIN',30)");
    await db.query("select public.fijar_tiempo_estandar('SERV-ALIN',45)");
    await como("vendedor");
    const servicios = await filas<{ id: string; minutos: number | null }>(
      "select id,minutos from public.servicios_tiempo_estandar_erp()",
    );
    assert.deepEqual(servicios, [{ id: "SERV-ALIN", minutos: 45 }]);

    const visita = await ingresar();
    const ot = await orden(visita);
    await enReparacion(visita);

    // Con servicio: copia nombre y tiempo estándar.
    await como("vendedor");
    const alineamiento = await agregar(
      ot,
      null,
      "SERV-ALIN",
      ids.mecanico,
      null,
    );
    // Tarea libre: exige descripción y minutos.
    await assert.rejects(
      agregar(ot, "Re", null, null, 30),
      /Describe la tarea/,
    );
    await assert.rejects(
      agregar(ot, "Revisar frenos", null, null, null),
      /tiempo estándar/,
    );
    await assert.rejects(
      agregar(ot, null, "SERV-BAJA", null, 20),
      /servicio activo/,
    );
    await assert.rejects(
      agregar(ot, "Revisar frenos", null, ids.otro, 30),
      /asignado a la orden/,
    );
    const frenos = await agregar(ot, "Revisar frenos", null, null, 30);
    const tareas = await filas<{
      descripcion: string;
      minutos_estandar: number;
      mecanico_id: string | null;
      estado: string;
    }>(
      "select descripcion,minutos_estandar,mecanico_id::text,estado from public.ot_tareas where orden_id=$1 order by creada, descripcion",
      [ot],
    );
    assert.deepEqual(
      tareas.map((t) => [t.descripcion, t.minutos_estandar, t.estado]),
      [
        ["Alineamiento ficticio", 45, "pendiente"],
        ["Revisar frenos", 30, "pendiente"],
      ],
    );
    assert.equal(tareas[0].mecanico_id, ids.mecanico);

    // Permisos: el mecánico y caja no agregan; el mecánico ve las tareas de su orden.
    await como("mecanico");
    await assert.rejects(
      agregar(ot, "Otra", null, null, 10),
      /Solo administración o ventas/,
    );
    assert.equal(
      await uno<number>(
        "select count(*)::int as r from public.ot_tareas where orden_id=$1",
        [ot],
      ),
      2,
    );
    await como("otro");
    assert.equal(
      await uno<number>("select count(*)::int as r from public.ot_tareas"),
      0,
    );
    await como("caja");
    await assert.rejects(
      agregar(ot, "Otra", null, null, 10),
      /Solo administración o ventas/,
    );

    // Cambiar mecánico o minutos y anular con motivo; nada se borra.
    await como("vendedor");
    await db.query("select public.actualizar_tarea_ot($1,$2,40)", [
      frenos,
      ids.mecanico,
    ]);
    assert.equal(
      await uno<number>(
        "select minutos_estandar as r from public.ot_tareas where id=$1",
        [frenos],
      ),
      40,
    );
    await assert.rejects(
      db.query("select public.anular_tarea_ot($1,'x')", [frenos]),
      /motivo/,
    );
    await db.query("select public.anular_tarea_ot($1,'Duplicada')", [frenos]);
    await assert.rejects(
      db.query("select public.anular_tarea_ot($1,'Otra vez')", [frenos]),
      /ya está anulada/,
    );
    await assert.rejects(
      db.query("delete from public.ot_tareas"),
      /permission denied/,
    );
    assert.ok(
      (
        await filas<{ detalle: string }>(
          "select detalle from public.ot_eventos where orden_id=$1 and tipo='nota'",
          [ot],
        )
      ).some(
        (e) =>
          e.detalle ===
          "Tarea agregada: Alineamiento ficticio (45 min estándar)",
      ),
    );
    assert.ok(alineamiento);
  } finally {
    await db.close();
  }
});

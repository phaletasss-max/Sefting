import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, prepararTaller } from "./taller-fixture.ts";

test("PT-22.2: cronómetro por mecánico, uno activo a la vez", async () => {
  const { db, como, uno, filas, ingresar, enReparacion, orden } =
    await prepararTaller();
  const tarea = (ot: string, descripcion: string, mecanico: string | null) =>
    uno<string>("select public.agregar_tarea_ot($1,$2,null,$3,30)::text as r", [
      ot,
      descripcion,
      mecanico,
    ]);
  const accion = (f: string, t: string) =>
    db.query(`select public.${f}_tarea_ot($1)`, [t]);
  const estadoTarea = (t: string) =>
    uno<string>("select estado as r from public.ot_tareas where id=$1", [t]);
  try {
    const v1 = await ingresar();
    const ot1 = await orden(v1);
    await enReparacion(v1);
    const v2 = await ingresar();
    const ot2 = await orden(v2);
    await enReparacion(v2);
    await como("vendedor");
    const a = await tarea(ot1, "Cambiar amortiguadores", ids.mecanico);
    const b = await tarea(ot1, "Revisar rótulas", null);
    const c = await tarea(ot2, "Ajustar frenos", ids.mecanico);
    const ajena = await tarea(ot1, "Tarea de otro", null);

    // Solo el mecánico asignado inicia; ventas no lleva cronómetro.
    await assert.rejects(accion("iniciar", a), /Solo el mecánico/);
    await como("otro");
    await assert.rejects(accion("iniciar", a), /Acceso denegado/);
    await como("mecanico");
    await accion("iniciar", a);
    assert.equal(await estadoTarea(a), "en_curso");

    // Un segundo inicio con uno activo se rechaza, en la misma u otra orden.
    await assert.rejects(
      accion("iniciar", b),
      /cronómetro activo en «Cambiar amortiguadores»/,
    );
    await assert.rejects(accion("iniciar", c), /cronómetro activo/);
    await assert.rejects(accion("iniciar", a), /cronómetro activo/);

    // Pausar cierra el tramo; luego puede iniciar otra.
    await accion("pausar", a);
    await assert.rejects(accion("pausar", a), /No tienes un cronómetro activo/);
    await accion("iniciar", b);
    assert.equal(
      await uno<string>(
        "select mecanico_id::text as r from public.ot_tareas where id=$1",
        [b],
      ),
      ids.mecanico,
    );
    await accion("terminar", b);
    assert.equal(await estadoTarea(b), "terminada");
    await assert.rejects(accion("iniciar", b), /terminada o anulada/);
    await accion("iniciar", a);
    await accion("pausar", a);
    await accion("iniciar", a);

    const tramos = await filas<{ cerrado_por: string | null }>(
      "select cerrado_por from public.ot_tiempos where tarea_id=$1 order by inicio, fin nulls last",
      [a],
    );
    assert.deepEqual(
      tramos.map((t) => t.cerrado_por),
      ["pausa", "pausa", null],
    );

    // La vista del mecánico muestra sus tareas abiertas y el cronómetro activo.
    const mias = await filas<{
      descripcion: string;
      activo_desde: string | null;
    }>("select descripcion, activo_desde from public.mis_tareas_erp()");
    assert.deepEqual(
      mias.map((t) => [t.descripcion, t.activo_desde !== null]),
      [
        ["Cambiar amortiguadores", true],
        ["Tarea de otro", false],
        ["Ajustar frenos", false],
      ],
    );

    // Los tramos no se modifican ni se borran, y otro mecánico no los ve.
    await assert.rejects(
      db.query("update public.ot_tiempos set fin=now()"),
      /permission denied/,
    );
    await db.exec("reset role");
    await assert.rejects(
      db.query(
        "update public.ot_tiempos set inicio=inicio - interval '1 hour' where tarea_id=$1",
        [b],
      ),
      /no se modifican/,
    );
    await como("otro");
    assert.equal(
      await uno<number>("select count(*)::int as r from public.ot_tiempos"),
      0,
    );

    // Si la orden espera repuestos, su cronómetro se cierra solo.
    await como("mecanico");
    await db.query(
      "select public.cambiar_estado_ot($1,'esperando_repuestos','Amortiguadores en camino')",
      [ot1],
    );
    assert.equal(
      await uno<number>(
        "select count(*)::int as r from public.ot_tiempos where fin is null",
      ),
      0,
    );
    await assert.rejects(accion("iniciar", a), /no está en diagnóstico/);

    // Ventas puede terminar una tarea olvidada.
    await como("vendedor");
    await accion("terminar", ajena);
    assert.equal(await estadoTarea(ajena), "terminada");
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, prepararTaller } from "./taller-fixture.ts";

test("PT-21.3: bahía, fecha prometida y varios mecánicos por orden", async () => {
  const { db, como, uno, filas, ingresar, avanzar, orden } =
    await prepararTaller();
  const asignar = (
    ot: string,
    mecanicos: string[],
    responsable: string | null,
  ) =>
    db.query("select public.asignar_mecanicos_ot($1,$2,$3)", [
      ot,
      mecanicos,
      responsable,
    ]);
  const ubicar = (ot: string, bahia: string | null, fecha: string | null) =>
    db.query("select public.ubicar_ot($1,$2,$3)", [ot, bahia, fecha]);
  const pasadoManana = new Date(Date.now() + 2 * 86400000).toISOString();
  try {
    const v1 = await ingresar();
    const v2 = await ingresar();
    const ot1 = await orden(v1);
    const ot2 = await orden(v2);
    await como("vendedor");
    const bahias = await filas<{ id: string; nombre: string }>(
      "select id::text, nombre from public.bahias order by orden",
    );
    assert.deepEqual(
      bahias.map((b) => b.nombre),
      ["Patio", "Bahía 1", "Bahía 2", "Elevador", "Lavado"],
    );
    const [patio, bahia1] = bahias.map((b) => b.id);

    // Permisos y validaciones de la asignación.
    for (const rol of ["caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(
        asignar(ot1, [ids.mecanico], ids.mecanico),
        /Acceso denegado/,
      );
      await assert.rejects(ubicar(ot1, bahia1, null), /Acceso denegado/);
    }
    await como("vendedor");
    await assert.rejects(
      asignar(ot1, [ids.mecanico, ids.vendedor], ids.mecanico),
      /mecánicos activos/,
    );
    await assert.rejects(
      asignar(ot1, [ids.mecanico], ids.otro),
      /responsable entre los mecánicos/,
    );
    await assert.rejects(
      asignar(ot1, [ids.mecanico], null),
      /responsable entre los mecánicos/,
    );

    // Dos mecánicos, uno responsable: ambos ven la orden; el responsable es el operador.
    await asignar(ot1, [ids.mecanico, ids.otro], ids.otro);
    assert.equal(
      await uno(
        "select operador_id::text as r from public.ordenes_trabajo where id=$1",
        [ot1],
      ),
      ids.otro,
    );
    for (const rol of ["mecanico", "otro"] as const) {
      await como(rol);
      assert.deepEqual(
        (
          await filas<{ id: string }>(
            "select id::text from public.ordenes_trabajo",
          )
        ).map((o) => o.id),
        [ot1],
      );
      // El mecánico asignado (no responsable) también mueve su orden.
    }
    await como("mecanico");
    await db.query(
      "select public.cambiar_estado_ot($1,'en_diagnostico',null)",
      [ot1],
    );
    // Al generar la orden con otro responsable, la lista lo refleja.
    await como("vendedor");
    await avanzar(v1, "cotizado", { descripcion: "Frenos", subtotal: "120" });
    await avanzar(v1, "aprobado");
    await avanzar(v1, "en_proceso", {
      operador_id: ids.mecanico,
      instrucciones: "Cambiar pastillas y rectificar discos",
      garantia_dias: 15,
    });
    assert.deepEqual(
      await filas(
        "select mecanico_id::text as m, responsable, retirado is not null as retirado from public.ot_mecanicos where orden_id=$1 order by asignado, mecanico_id",
        [ot1],
      ),
      [
        { m: ids.mecanico, responsable: true, retirado: false },
        { m: ids.otro, responsable: false, retirado: false },
      ],
    );
    // Quitar a un mecánico lo deja retirado (no se borra) y deja de ver la orden.
    await asignar(ot1, [ids.mecanico], ids.mecanico);
    await como("otro");
    assert.equal(
      (await filas("select id from public.ordenes_trabajo")).length,
      0,
    );
    await como("vendedor");
    assert.equal(
      await uno<number>(
        "select count(*)::int as r from public.ot_mecanicos where orden_id=$1",
        [ot1],
      ),
      2,
    );
    await assert.rejects(
      asignar(ot1, [], null),
      /necesita un mecánico responsable/,
    );

    // Bahías: una exclusiva recibe un vehículo; el patio, varios.
    await ubicar(ot1, bahia1, pasadoManana);
    await assert.rejects(
      ubicar(ot2, bahia1, null),
      /Bahía 1 está ocupada por la orden OT-000001/,
    );
    await ubicar(ot2, patio, null);
    await ubicar(ot1, patio, pasadoManana);
    await assert.rejects(
      ubicar(ot2, patio, "2001-01-01T00:00:00Z"),
      /posterior al ingreso/,
    );
    await ubicar(ot2, bahia1, null);

    // Orden vencida: fecha prometida pasada sin terminar.
    await db.exec("reset role");
    await db.query(
      "update public.ordenes_trabajo set fecha_prometida = now() - interval '1 hour' where id=$1",
      [ot2],
    );
    await como("vendedor");
    const tablero = await uno<{
      bahias: { nombre: string; ocupada_por: { codigo: string }[] | null }[];
      abiertas: {
        codigo: string;
        bahia: string | null;
        vencida: boolean;
        mecanicos: string[];
      }[];
    }>("select public.tablero_taller_erp() as r");
    assert.deepEqual(
      tablero?.bahias
        .filter((b) => b.ocupada_por)
        .map((b) => [b.nombre, b.ocupada_por?.map((o) => o.codigo)]),
      [
        ["Patio", ["OT-000001"]],
        ["Bahía 1", ["OT-000002"]],
      ],
    );
    assert.deepEqual(
      tablero?.abiertas.map((f) => [f.codigo, f.bahia, f.vencida, f.mecanicos]),
      [
        ["OT-000001", "Patio", false, ["Perfil mecanico"]],
        ["OT-000002", "Bahía 1", true, []],
      ],
    );
    // Nadie escribe en las tablas directamente.
    await assert.rejects(
      db.query("delete from public.ot_mecanicos"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("insert into public.bahias(nombre) values ('Rampa')"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

test("PT-21.3: la fecha prometida se lee y se escribe en hora de Lima", async () => {
  const { fechaLocalLima, desdeFechaLocalLima } =
    await import("../src/lib/sistema/orden-trabajo.ts");
  assert.equal(fechaLocalLima("2026-12-05T03:30:00Z"), "2026-12-04T22:30");
  assert.equal(
    desdeFechaLocalLima("2026-12-04T22:30"),
    "2026-12-05T03:30:00.000Z",
  );
  assert.equal(desdeFechaLocalLima("mañana"), null);
  assert.equal(fechaLocalLima(null), "");
});

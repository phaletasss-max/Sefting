import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";

// Turnos, importes y motivos ficticios.
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("solo el admin reabre un turno cerrado hoy, con motivo, sin borrar el cierre (PT-10.2)", async () => {
  const { db, usar } = await baseErp();
  const turno = id(7101);
  const reabrir = (motivo: string, t = turno) =>
    db.query<{ id: string }>("select public.reabrir_turno_caja($1,$2) as id", [
      t,
      motivo,
    ]);
  const cerrar = (cierre: number, conteo: object, explicacion: string | null) =>
    db.query("select public.cerrar_turno_caja_arqueo($1,$2,$3::jsonb,$4)", [
      id(cierre),
      turno,
      JSON.stringify(conteo),
      explicacion,
    ]);
  try {
    await usar("caja");
    await db.query("select public.abrir_turno_caja($1,100)", [turno]);
    await cerrar(7110, { "100": 1 }, null);

    // El cajero no puede reabrir; tampoco el vendedor.
    await assert.rejects(
      reabrir("Faltó registrar un cobro"),
      /Acceso denegado/,
    );
    await usar("vendedor");
    await assert.rejects(
      reabrir("Faltó registrar un cobro"),
      /Acceso denegado/,
    );

    await usar("admin");
    await assert.rejects(reabrir("  "), /motivo de la reapertura/);
    await assert.rejects(reabrir("Motivo", id(7199)), /no encontrado/);
    assert.deepEqual((await reabrir("Faltó registrar un cobro")).rows, [
      { id: turno },
    ]);
    // Reintento idéntico: no falla ni repite.
    await reabrir("Faltó registrar un cobro");
    await assert.rejects(reabrir("Otro motivo"), /ya está abierto/);

    const turnoAbierto = await db.query(
      "select cerrada, efectivo_contado, diferencia from public.resumen_turnos_caja where id=$1",
      [turno],
    );
    assert.deepEqual(turnoAbierto.rows, [
      { cerrada: null, efectivo_contado: null, diferencia: null },
    ]);
    const cierres = async () =>
      (
        await db.query(
          "select id, efectivo_contado::text, motivo_reapertura, reabierto is not null as reabierto from public.caja_cierres where turno_id=$1 order by cerrado",
          [turno],
        )
      ).rows;
    assert.deepEqual(await cierres(), [
      {
        id: id(7110),
        efectivo_contado: "100.00",
        motivo_reapertura: "Faltó registrar un cobro",
        reabierto: true,
      },
    ]);

    // El cajero vuelve a operar y cierra de nuevo: queda un segundo cierre.
    await usar("caja");
    await db.query(
      "select public.registrar_movimiento_caja($1,$2,'ingreso',20,'Cobro olvidado')",
      [id(7111), turno],
    );
    await cerrar(7112, { "100": 1, "20": 1 }, null);
    assert.equal((await cierres()).length, 2);

    // Con otro turno abierto del mismo operador no se reabre.
    await usar("admin");
    await reabrir("Segunda revisión");
    await usar("caja");
    await cerrar(7113, { "100": 1, "20": 1 }, null);
    await db.query("select public.abrir_turno_caja($1,10)", [id(7102)]);
    await usar("admin");
    await assert.rejects(reabrir("Tercera revisión"), /otro turno abierto/);

    // Un turno cerrado otro día no se reabre.
    await db.exec("reset role");
    const ayer = id(7103);
    await db.query(
      `insert into public.caja_turnos (id, operador_id, apertura, abierta, cerrada, cerrada_por, efectivo_esperado_cierre, efectivo_contado)
       values ($1, $2, 0, now() - interval '2 days', now() - interval '2 days' + interval '1 hour', $2, 0, 0)`,
      [ayer, "00000000-0000-4000-8000-000000003201"],
    );
    // Un cierre de hoy hecho antes del arqueo (sin registro en caja_cierres) sí se reabre.
    const anterior = id(7104);
    await db.query(
      `insert into public.caja_turnos (id, operador_id, apertura, abierta, cerrada, cerrada_por, efectivo_esperado_cierre, efectivo_contado)
       values ($1, $2, 5, now(), now(), $2, 5, 4)`,
      [anterior, "00000000-0000-4000-8000-000000003205"],
    );
    await usar("admin");
    await assert.rejects(reabrir("Revisión", ayer), /cerrado hoy/);
    await reabrir("Revisión del cierre anterior", anterior);
    const historico = await db.query(
      "select origen, efectivo_esperado::text, efectivo_contado::text, explicacion from public.caja_cierres where turno_id=$1",
      [anterior],
    );
    assert.deepEqual(historico.rows, [
      {
        origen: "anterior",
        efectivo_esperado: "5.00",
        efectivo_contado: "4.00",
        explicacion: null,
      },
    ]);

    // Queda en auditoría: el turno (antes cerrado) y la marca de reapertura.
    await db.exec("reset role");
    const auditoria = await db.query<{ n: number }>(
      "select count(*)::int as n from public.auditoria where tabla='caja_cierres' and operacion='UPDATE' and despues->>'motivo_reapertura' is not null",
    );
    assert.equal(auditoria.rows[0].n, 3);
  } finally {
    await db.close();
  }
});

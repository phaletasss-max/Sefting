import assert from "node:assert/strict";
import { test } from "node:test";
import { prepararTaller } from "./taller-fixture.ts";

type SinRecoger = {
  codigo: string;
  dias_sin_recoger: number;
  fuera_de_gracia: boolean;
};

test("PT-21.5: días en taller y vehículos terminados sin recoger según la gracia", async () => {
  const { db, como, uno, ingresar, enReparacion, orden } =
    await prepararTaller();
  try {
    const terminada = await ingresar();
    const reciente = await ingresar();
    const enCurso = await ingresar();
    for (const v of [terminada, reciente]) {
      await enReparacion(v);
      await db.query(
        "select public.cambiar_estado_ot($1,'control_calidad',null)",
        [await orden(v)],
      );
      await db.query("select public.cambiar_estado_ot($1,'terminado',null)", [
        await orden(v),
      ]);
    }
    // La primera terminó hace 5 días e ingresó hace 8 (hora de Lima).
    await db.exec("reset role");
    await db.query(
      "update public.visitas set ingreso = now() - interval '8 days' where id=$1",
      [terminada],
    );
    await db.query(
      "update public.ordenes_trabajo set finalizada = now() - interval '5 days' where visita_id=$1",
      [terminada],
    );
    await como("vendedor");
    const sinRecoger = await uno<SinRecoger[]>(
      "select public.vehiculos_sin_recoger_erp() as r",
    );
    assert.deepEqual(
      sinRecoger?.map((f) => [f.codigo, f.dias_sin_recoger, f.fuera_de_gracia]),
      [
        ["OT-000001", 5, true],
        ["OT-000002", 0, false],
      ],
    );
    const tablero = await uno<{
      dias_gracia: number;
      abiertas: {
        codigo: string;
        dias_taller: number;
        dias_sin_recoger: number | null;
      }[];
    }>("select public.tablero_taller_erp() as r");
    assert.equal(tablero?.dias_gracia, 3);
    assert.deepEqual(
      tablero?.abiertas.map((f) => [
        f.codigo,
        f.dias_taller,
        f.dias_sin_recoger,
      ]),
      [
        ["OT-000001", 8, 5],
        ["OT-000002", 0, 0],
        ["OT-000003", 0, null],
      ],
    );
    assert.ok(enCurso);

    // Con 7 días de gracia deja de estar fuera de plazo. Solo administración la cambia.
    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(
        db.query("select public.actualizar_parametros_taller(7)"),
        /Solo administración/,
      );
    }
    await como("admin");
    await assert.rejects(
      db.query("select public.actualizar_parametros_taller(90)"),
      /0 a 60/,
    );
    await db.query("select public.actualizar_parametros_taller(7)");
    assert.equal(
      (
        await uno<SinRecoger[]>(
          "select public.vehiculos_sin_recoger_erp() as r",
        )
      )?.filter((f) => f.fuera_de_gracia).length,
      0,
    );
    await como("mecanico");
    await assert.rejects(
      db.query("select public.vehiculos_sin_recoger_erp()"),
      /Acceso denegado/,
    );
    await assert.rejects(
      db.query("update public.parametros_taller set dias_gracia_recojo=1"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

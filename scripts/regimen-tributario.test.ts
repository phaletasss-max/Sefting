import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";

// Valores de ejemplo SOLO para la prueba: no son la UIT ni los topes reales.

test("régimen: historial por periodo, confirmación y parámetros por año", async () => {
  const { db, usar } = await baseErp();
  try {
    const cambiar = (
      regimen: string,
      desde: string,
      confirmado = true,
      motivo = "Indicación del contador",
    ) =>
      db.query<{ id: string }>(
        "select public.cambiar_regimen_tributario($1,$2::date,$3,$4) as id",
        [regimen, desde, motivo, confirmado],
      );
    const periodo = async (p: string) =>
      (
        await db.query<{ r: { regimen: string | null } }>(
          "select public.regimen_periodo_erp($1) as r",
          [p],
        )
      ).rows[0].r.regimen;

    await usar("vendedor");
    await assert.rejects(cambiar("RER", "2025-01-01"), /Acceso denegado/);
    await usar("caja");
    await assert.rejects(cambiar("RER", "2025-01-01"), /Acceso denegado/);

    await usar("admin");
    await assert.rejects(cambiar("XYZ", "2025-01-01"), /régimen válido/);
    await assert.rejects(cambiar("RER", "2025-01-15"), /primer día de un mes/);
    await assert.rejects(cambiar("RER", "2100-01-01"), /no puede ser futura/);
    await assert.rejects(cambiar("RER", "2025-01-01", false), /Confirma/);
    await assert.rejects(cambiar("RER", "2025-01-01", true, "x"), /motivo/);
    await assert.rejects(
      db.query("select public.actualizar_regimen_tributario('RMT')"),
      /fecha de inicio y motivo/,
    );
    await assert.rejects(
      db.query("select public.actualizar_regimen_tributario('OTRO')"),
      /Régimen inválido/,
    );

    const rer = (await cambiar("RER", "2025-01-01")).rows[0].id;
    assert.equal((await cambiar("RER", "2025-01-01")).rows[0].id, rer);
    await assert.rejects(cambiar("RMT", "2025-01-01"), /anúlalo/);
    await assert.rejects(
      cambiar("RER", "2025-03-01"),
      /ya está en ese régimen/,
    );
    await cambiar("RMT", "2025-07-01");

    // Un reporte de un mes anterior al cambio usa el régimen de ese mes.
    assert.equal(await periodo("2025-05"), "RER");
    assert.equal(await periodo("2025-07"), "RMT");
    assert.equal(await periodo("2024-12"), null);
    await assert.rejects(periodo("2025-13"), /Periodo inválido/);
    await usar("caja");
    assert.equal(await periodo("2025-06"), "RER");
    await usar("vendedor");
    await assert.rejects(periodo("2025-06"), /Acceso denegado/);

    await db.exec("reset role");
    assert.equal(
      (
        await db.query<{ regimen_tributario: string }>(
          "select regimen_tributario from public.empresa",
        )
      ).rows[0].regimen_tributario,
      "RMT",
    );

    // Anular un registro equivocado devuelve el régimen anterior, sin borrar nada.
    await usar("admin");
    const nrus = (await cambiar("NRUS", "2025-09-01")).rows[0].id;
    await usar("vendedor");
    await assert.rejects(
      db.query(
        "select public.anular_regimen_historial($1,'Error de digitación')",
        [nrus],
      ),
      /Acceso denegado/,
    );
    await usar("admin");
    await assert.rejects(
      db.query("select public.anular_regimen_historial($1,'x')", [nrus]),
      /motivo/,
    );
    await db.query(
      "select public.anular_regimen_historial($1,'Error de digitación')",
      [nrus],
    );
    assert.equal(await periodo("2025-10"), "RMT");
    assert.equal(
      (await db.query("select id from public.regimen_empresa_historial")).rows
        .length,
      3,
    );

    // Parámetros por año: se guardan con fuente y solo se usan confirmados.
    const guardar = (
      clave: string,
      valor: string,
      regimen: string | null = null,
      unidad = "soles",
    ) =>
      db.query<{ id: string }>(
        "select public.guardar_parametro_tributario(2025,$1,$2,$3::numeric,$4,'Fuente ficticia de prueba',date '2025-01-01') as id",
        [regimen, clave, valor, unidad],
      );
    const valor = async (clave: string, regimen: string | null = null) => {
      await db.exec("reset role");
      return (
        await db.query<{ v: string | null }>(
          "select privado.parametro_tributario(2025,$1,$2)::text as v",
          [regimen, clave],
        )
      ).rows[0].v;
    };

    await assert.rejects(guardar("uit", "1000", "RER"), /no lleva régimen/);
    await assert.rejects(
      guardar("tope_ingresos_anio", "100"),
      /no lleva régimen/,
    );
    await assert.rejects(guardar("otro", "100"), /Parámetro inválido/);
    await assert.rejects(guardar("uit", "-1"), /positivo/);
    await assert.rejects(
      guardar("uit", "1000", null, "uit"),
      /Unidad inválida/,
    );
    const uit = (await guardar("uit", "1000")).rows[0].id;
    assert.equal((await guardar("uit", "1000")).rows[0].id, uit);
    const tope = (await guardar("tope_ingresos_anio", "50", "RMT", "uit"))
      .rows[0].id;
    assert.equal(await valor("tope_ingresos_anio", "RMT"), null);

    await usar("admin");
    await assert.rejects(
      db.query("select public.confirmar_parametro_tributario($1,'')", [uit]),
      /nombre del contador/,
    );
    await db.query(
      "select public.confirmar_parametro_tributario($1,'Contador Ficticio')",
      [uit],
    );
    await db.query(
      "select public.confirmar_parametro_tributario($1,'Contador Ficticio')",
      [tope],
    );
    assert.equal(await valor("uit"), "1000.00");
    assert.equal(await valor("tope_ingresos_anio", "RMT"), "50000.0000");

    // Cambiar un valor deja el anterior como reemplazado y el nuevo pendiente de confirmar.
    await usar("admin");
    const nueva = (await guardar("uit", "1100")).rows[0].id;
    assert.notEqual(nueva, uit);
    assert.equal(await valor("uit"), null);
    await usar("admin");
    await db.query(
      "select public.confirmar_parametro_tributario($1,'Contador Ficticio')",
      [nueva],
    );
    assert.equal(await valor("tope_ingresos_anio", "RMT"), "55000.0000");
    await usar("admin");
    await assert.rejects(
      db.query(
        "select public.confirmar_parametro_tributario($1,'Contador Ficticio')",
        [uit],
      ),
      /reemplazado/,
    );
    await db.query(
      "select public.retirar_parametro_tributario($1,'Ya no aplica')",
      [tope],
    );
    assert.equal(await valor("tope_ingresos_anio", "RMT"), null);

    await usar("vendedor");
    await assert.rejects(guardar("uit", "1200"), /Acceso denegado/);
    assert.equal(
      (await db.query("select id from public.parametros_tributarios")).rows
        .length,
      0,
    );
    await usar("caja");
    assert.equal(
      (await db.query("select id from public.regimen_empresa_historial")).rows
        .length,
      0,
    );
    await assert.rejects(
      db.query("delete from public.parametros_tributarios"),
      /permission denied/,
    );

    await db.exec("reset role");
    const auditoria = await db.query<{ tabla: string; total: number }>(
      "select tabla, count(*)::int as total from public.auditoria where tabla in ('regimen_empresa_historial','parametros_tributarios') group by tabla order by tabla",
    );
    assert.deepEqual(
      auditoria.rows.map((f) => f.tabla),
      ["parametros_tributarios", "regimen_empresa_historial"],
    );
  } finally {
    await db.close();
  }
});

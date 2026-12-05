import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import { leerObligaciones } from "../src/lib/sistema/obligaciones-regimen.ts";

// Obligaciones, rangos y UIT de EJEMPLO, solo para la prueba.

test("las obligaciones del régimen dependen del régimen, los ingresos y la confirmación", async () => {
  const { db, usar } = await baseErp();
  const admin = usuariosPrueba.admin;
  const guardar = async (
    obligacion: string,
    desde: number,
    hasta: number | null,
    unidad = "soles",
    regimen = "RMT",
    enlace: string | null = null,
    id: string | null = null,
  ) =>
    (
      await db.query<{ id: string }>(
        "select public.guardar_obligacion_regimen($1,$2,$3,$4,$5,$6,$7,'Indicación ficticia del contador') as id",
        [id, regimen, desde, hasta, unidad, obligacion, enlace],
      )
    ).rows[0].id;
  const confirmar = (id: string) =>
    db.query(
      "select public.confirmar_obligacion_regimen($1,'Contador Ficticio')",
      [id],
    );
  const empresa = async () =>
    (
      await db.query<{ r: unknown }>(
        "select public.obligaciones_empresa_erp(extract(year from now() at time zone 'America/Lima')::int) as r",
      )
    ).rows[0].r;
  try {
    await db.exec(`
      insert into public.ventas_taller(id,cliente,subtotal,igv,registrada_por,solicitud_mostrador)
      values (gen_random_uuid(),'Venta ficticia',5000,900,'${admin}','[]');
    `);
    await usar("vendedor");
    await assert.rejects(guardar("Registro", 0, null), /Acceso denegado/);
    await assert.rejects(empresa(), /Acceso denegado/);

    await usar("admin");
    await db.query(
      "select public.cambiar_regimen_tributario('RMT', date '2025-01-01', 'Indicación del contador', true)",
    );
    await assert.rejects(guardar("x", 0, null), /Describe la obligación/);
    await assert.rejects(guardar("Registro", 100, 50), /rango de ingresos/);
    await assert.rejects(
      guardar("Registro", 0, null, "soles", "RMT", "https://ejemplo.pe"),
      /ruta del sistema/,
    );

    const ventas = await guardar(
      "Registro de Ventas",
      0,
      null,
      "soles",
      "RMT",
      "/sistema/reportes/registros",
    );
    const chico = await guardar("Libro de ejemplo pequeño", 0, 3);
    const grande = await guardar("Libro de ejemplo grande", 3, null, "uit");
    await guardar("Solo de otro régimen", 0, null, "soles", "RER");

    let r = leerObligaciones(await empresa());
    assert.ok(r);
    assert.equal(r.obligaciones.length, 0);
    assert.equal(r.pendientes_confirmar, 3);

    for (const id of [ventas, chico, grande]) await confirmar(id);
    r = leerObligaciones(await empresa());
    assert.ok(r);
    // Sin UIT confirmada, lo expresado en UIT no se evalúa y se avisa.
    assert.equal(r.falta_uit, true);
    assert.deepEqual(r.obligaciones.map((o) => o.obligacion).sort(), [
      "Registro de Ventas",
    ]);

    const uit = (
      await db.query<{ id: string }>(
        "select public.guardar_parametro_tributario(extract(year from now() at time zone 'America/Lima')::int,null,'uit',1000,'soles','Fuente ficticia',(now() at time zone 'America/Lima')::date) as id",
      )
    ).rows[0].id;
    await db.query(
      "select public.confirmar_parametro_tributario($1,'Contador Ficticio')",
      [uit],
    );
    r = leerObligaciones(await empresa());
    assert.ok(r);
    assert.deepEqual(
      r.obligaciones.map((o) => o.obligacion),
      ["Libro de ejemplo grande", "Registro de Ventas"],
    );
    assert.equal(
      r.obligaciones.find((o) => o.obligacion === "Registro de Ventas")?.enlace,
      "/sistema/reportes/registros",
    );

    // Corregir crea una fila nueva pendiente; retirar no borra.
    const corregida = await guardar(
      "Libro de ejemplo grande corregido",
      3,
      null,
      "uit",
      "RMT",
      null,
      grande,
    );
    assert.notEqual(corregida, grande);
    r = leerObligaciones(await empresa());
    assert.equal(r?.obligaciones.length, 1);
    await assert.rejects(
      db.query("select public.retirar_obligacion_regimen($1,'x')", [ventas]),
      /motivo/,
    );
    await db.query(
      "select public.retirar_obligacion_regimen($1,'Ya no aplica')",
      [ventas],
    );
    await usar("caja");
    assert.equal(leerObligaciones(await empresa())?.obligaciones.length, 0);
    assert.equal(
      (await db.query("select id from public.obligaciones_regimen")).rows
        .length,
      0,
    );
    await db.exec("reset role");
    assert.equal(
      (await db.query("select id from public.obligaciones_regimen")).rows
        .length,
      5,
    );
  } finally {
    await db.close();
  }
});

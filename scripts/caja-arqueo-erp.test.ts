import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";

// Turnos, importes y operadores ficticios.
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

test("el cierre por denominación calcula lo contado y exige explicar la diferencia (PT-10.1)", async () => {
  const { db, usar } = await baseErp();
  const turno = id(7001);
  const cerrar = (cierre: string, conteo: object, explicacion: string | null) =>
    db.query<{ id: string }>(
      "select public.cerrar_turno_caja_arqueo($1,$2,$3::jsonb,$4) as id",
      [cierre, turno, JSON.stringify(conteo), explicacion],
    );
  try {
    await usar("caja");
    await db.query("select public.abrir_turno_caja($1,100)", [turno]);
    await db.query(
      "select public.registrar_movimiento_caja($1,$2,'ingreso',25.80,'Ingreso de prueba')",
      [id(7002), turno],
    );
    // Esperado: 100 + 25.80 = 125.80.

    // Validaciones del conteo.
    await assert.rejects(
      cerrar(id(7010), { "3": 1 }, null),
      /Denominación no válida/,
    );
    await assert.rejects(
      cerrar(id(7010), { "100": -1 }, null),
      /número entero/,
    );
    await assert.rejects(
      cerrar(id(7010), { "100": "1.5" }, null),
      /número entero/,
    );
    await assert.rejects(
      cerrar(id(7010), { "0.5": 1, "0.50": 2 }, null),
      /repetida/,
    );
    await assert.rejects(
      db.query(
        "select public.cerrar_turno_caja_arqueo($1,$2,'[]'::jsonb,null)",
        [id(7010), turno],
      ),
      /conteo de billetes/,
    );

    // Faltante de S/ 0.20 sin explicación: se rechaza con el detalle.
    const conteoCorto = { "100": 1, "20": 1, "5": 1, "0.50": 1, "0.10": 1 };
    await assert.rejects(
      cerrar(id(7010), conteoCorto, null),
      /faltante de S\/ 0\.20.*escribe la explicación/,
    );
    await assert.rejects(
      cerrar(id(7010), conteoCorto, "  "),
      /escribe la explicación/,
    );
    await assert.rejects(cerrar(id(7010), conteoCorto, "ab"), /entre 3 y 240/);
    // El cierre por importe total tampoco acepta la diferencia sin explicación.
    await assert.rejects(
      db.query("select public.cerrar_turno_caja($1,125.60)", [turno]),
      /arqueo por denominación/,
    );
    // Otro cajero no cierra el turno ajeno; el vendedor no tiene acceso.
    await usar("vendedor");
    await assert.rejects(
      cerrar(id(7010), conteoCorto, "Prueba"),
      /Acceso denegado/,
    );

    await usar("caja");
    assert.deepEqual(
      (await cerrar(id(7010), conteoCorto, "Vuelto mal entregado")).rows,
      [{ id: id(7010) }],
    );
    // Reintento idéntico: devuelve el mismo cierre.
    await cerrar(id(7010), conteoCorto, "Vuelto mal entregado");
    await assert.rejects(
      cerrar(id(7011), conteoCorto, "Otra"),
      /ya está cerrado/,
    );

    const resumen = await db.query(
      "select efectivo_esperado::text, efectivo_contado::text, diferencia::text from public.resumen_turnos_caja where id=$1",
      [turno],
    );
    assert.deepEqual(resumen.rows, [
      {
        efectivo_esperado: "125.80",
        efectivo_contado: "125.60",
        diferencia: "-0.20",
      },
    ]);
    const cierre = await db.query(
      "select origen, efectivo_esperado::text, efectivo_contado::text, diferencia::text, explicacion from public.caja_cierres where turno_id=$1",
      [turno],
    );
    assert.deepEqual(cierre.rows, [
      {
        origen: "denominacion",
        efectivo_esperado: "125.80",
        efectivo_contado: "125.60",
        diferencia: "-0.20",
        explicacion: "Vuelto mal entregado",
      },
    ]);
    const detalle = await db.query<{
      denominacion: string;
      cantidad: number;
      importe: string;
    }>(
      "select denominacion::text, cantidad, importe::text from public.caja_cierre_denominaciones where cierre_id=$1 and cantidad > 0 order by caja_cierre_denominaciones.denominacion desc",
      [id(7010)],
    );
    assert.deepEqual(detalle.rows, [
      { denominacion: "100.00", cantidad: 1, importe: "100.00" },
      { denominacion: "20.00", cantidad: 1, importe: "20.00" },
      { denominacion: "5.00", cantidad: 1, importe: "5.00" },
      { denominacion: "0.50", cantidad: 1, importe: "0.50" },
      { denominacion: "0.10", cantidad: 1, importe: "0.10" },
    ]);
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int as n from public.caja_cierre_denominaciones where cierre_id=$1",
          [id(7010)],
        )
      ).rows[0].n,
      11,
    );
    // Sin escritura directa.
    await assert.rejects(
      db.query("update public.caja_cierres set explicacion='x' where id=$1", [
        id(7010),
      ]),
      /permission denied/,
    );
    await assert.rejects(
      db.query("delete from public.caja_cierre_denominaciones"),
      /permission denied/,
    );

    // Turno cuadrado: no pide explicación; el cierre por importe total sigue sirviendo.
    const otro = id(7020);
    await db.query("select public.abrir_turno_caja($1,50)", [otro]);
    await db.query("select public.cerrar_turno_caja($1,50)", [otro]);
    await db.query("select public.cerrar_turno_caja($1,50)", [otro]);

    // El vendedor no ve cierres; el admin los ve todos y queda auditoría.
    await usar("vendedor");
    assert.equal(
      (await db.query("select * from public.caja_cierres")).rows.length,
      0,
    );
    await usar("admin");
    assert.equal(
      (await db.query("select * from public.caja_cierres")).rows.length,
      2,
    );
    await db.exec("reset role");
    const auditoria = await db.query<{ n: number }>(
      "select count(*)::int as n from public.auditoria where tabla in ('caja_cierres','caja_cierre_denominaciones')",
    );
    assert.equal(auditoria.rows[0].n, 13);
  } finally {
    await db.close();
  }
});

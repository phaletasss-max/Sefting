import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, uuid } from "./kardex-fixture.ts";

test("costo por venta y utilidad bruta del mes", async () => {
  const { db, usar } = await baseKardex();
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('UB-1','Batería','Eléctrico','Prueba','','UND','almacenable',true,10,23.60);
      insert into public.existencias values ('UB-E1','UB-1','ALM01',10);
    `);
    const venta = uuid(0x801);
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      venta,
      JSON.stringify([
        { producto: "UB-1", almacen: "ALM01", cantidad: "2", precio: "23.60" },
      ]),
    ]);
    // Vendedor no ve costos.
    assert.equal(
      (await db.query("select * from public.costo_ventas_erp")).rows.length,
      0,
    );
    await assert.rejects(
      db.query(
        "select public.utilidad_bruta_erp('demo', extract(year from now() at time zone 'America/Lima')::int)",
      ),
      /Acceso denegado/,
    );

    await usar("admin");
    assert.deepEqual(
      (
        await db.query(
          "select venta_neta::text, costo_total::text, utilidad_bruta::text, costo_completo from public.costo_ventas_erp where venta_id=$1",
          [venta],
        )
      ).rows,
      [
        {
          venta_neta: "40.00",
          costo_total: "20.00",
          utilidad_bruta: "20.00",
          costo_completo: true,
        },
      ],
    );
    const resumen = (
      await db.query<{
        r: { meses: Record<string, number | string | null>[] };
      }>(
        "select public.utilidad_bruta_erp('demo', extract(year from now() at time zone 'America/Lima')::int) as r",
      )
    ).rows[0].r;
    assert.equal(resumen.meses.length, 12);
    const mes = resumen.meses.at(-1);
    assert.deepEqual(
      {
        ventas: Number(mes?.ventas_netas),
        costo: Number(mes?.costo_ventas),
        utilidad: Number(mes?.utilidad_bruta),
        margen: Number(mes?.margen),
      },
      { ventas: 40, costo: 20, utilidad: 20, margen: 50 },
    );
    // La vista RUC solo cuenta ventas aceptadas por SUNAT.
    const ruc = (
      await db.query<{ r: { meses: { ventas_netas: number }[] } }>(
        "select public.utilidad_bruta_erp('ruc', extract(year from now() at time zone 'America/Lima')::int) as r",
      )
    ).rows[0].r;
    assert.equal(Number(ruc.meses.at(-1)?.ventas_netas), 0);
    // Anulada, la venta sale de la utilidad.
    await db.query(
      "select public.anular_venta_mostrador($1,'Venta registrada por error')",
      [venta],
    );
    const trasAnular = (
      await db.query<{ r: { meses: { utilidad_bruta: number }[] } }>(
        "select public.utilidad_bruta_erp('demo', extract(year from now() at time zone 'America/Lima')::int) as r",
      )
    ).rows[0].r;
    assert.equal(Number(trasAnular.meses.at(-1)?.utilidad_bruta), 0);
    await assert.rejects(
      db.query("select public.utilidad_bruta_erp('otra', 2026)"),
      /Vista o año inválido/,
    );
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("venta aprobada con detalle, cobros idempotentes y totales por rol", async () => {
  const db = await PGlite.create();
  const sujetos = {
    vendedor: "00000000-0000-4000-8000-000000000051",
    caja: "00000000-0000-4000-8000-000000000052",
    mecanico: "00000000-0000-4000-8000-000000000053",
  };
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const file of (await readdir("supabase/migrations"))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile(`supabase/migrations/${file}`, "utf8"));
    }
    for (const [rol, id] of Object.entries(sujetos)) {
      await db.query("insert into auth.users (id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Perfil de prueba',$2,false)",
        [id, rol],
      );
    }

    async function usar(rol: keyof typeof sujetos) {
      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [
        sujetos[rol],
      ]);
    }
    async function taller(rpc: string, payload: object) {
      return (
        await db.query<{ id: string }>(
          `select public.${rpc}($1::jsonb) as id`,
          [JSON.stringify(payload)],
        )
      ).rows[0].id;
    }
    await usar("vendedor");
    const vehiculo = await taller("registrar_vehiculo", {
      cliente_id: "",
      nombre: "Cliente de prueba",
      placa: "VVV-052",
      marca: "Prueba",
      modelo: "Test",
      kilometraje: 120,
    });
    const visita = await taller("ingresar_visita", {
      vehiculo_id: vehiculo,
      kilometraje: 130,
      combustible: "1/2",
    });
    const items = [
      {
        tipo: "servicio",
        descripcion: "Mano de obra",
        cantidad: "1",
        precio: "60.00",
      },
      {
        tipo: "repuesto",
        descripcion: "Insumo de prueba",
        cantidad: "2",
        precio: "20.00",
      },
    ];
    const crear = async (detalle: typeof items) =>
      (
        await db.query<{ id: string }>(
          "select public.crear_venta_taller($1, $2::jsonb) as id",
          [visita, JSON.stringify(detalle)],
        )
      ).rows[0].id;
    await assert.rejects(crear(items), /requiere aprobación/);
    await taller("avanzar_visita", {
      id: visita,
      estado: "cotizado",
      descripcion: "Servicio y repuesto",
      subtotal: 100,
    });
    await taller("avanzar_visita", { id: visita, estado: "aprobado" });
    assert.equal(
      (await db.query("select visita_id from public.cotizaciones_para_venta"))
        .rows.length,
      1,
    );
    await assert.rejects(crear(items.slice(0, 1)), /debe sumar el subtotal/);
    assert.equal(
      (await db.query("select id from public.ventas_taller")).rows.length,
      0,
    );
    const venta = await crear(items);
    assert.equal(await crear(items), venta);
    assert.equal(
      (await db.query("select visita_id from public.cotizaciones_para_venta"))
        .rows.length,
      0,
    );
    assert.deepEqual(
      (
        await db.query(
          "select subtotal::text, igv::text, total::text, saldo::text from public.resumen_ventas_taller",
        )
      ).rows,
      [{ subtotal: "100.00", igv: "18.00", total: "118.00", saldo: "118.00" }],
    );
    assert.equal(
      (await db.query("select id from public.ventas_taller_items")).rows.length,
      2,
    );
    // Sin repuestos de inventario, las líneas de taller cuestan 0 (PT-01.3).
    await db.exec("reset role");
    assert.deepEqual(
      (
        await db.query(
          "select count(*)::int as lineas, sum(costo_total)::text as costo from public.costos_venta_erp where venta_id=$1",
          [venta],
        )
      ).rows,
      [{ lineas: 2, costo: "0.00" }],
    );
    await usar("vendedor");

    const idCobro = "00000000-0000-4000-8000-000000000055";
    const idFinal = "00000000-0000-4000-8000-000000000056";
    const cobrar = (id: string, importe: string) =>
      db.query(
        "select public.registrar_cobro_taller($1,$2,$3,'efectivo',' prueba ')",
        [id, venta, importe],
      );
    await assert.rejects(cobrar(idCobro, "40"), /Acceso denegado/);
    await usar("caja");
    await assert.rejects(crear(items), /Acceso denegado/);
    await cobrar(idCobro, "40.00");
    await cobrar(idCobro, "40.00");
    await assert.rejects(cobrar(idCobro, "41.00"), /corresponde a otro cobro/);
    await assert.rejects(cobrar(idFinal, "78.01"), /excede el saldo/);
    assert.deepEqual(
      (
        await db.query(
          "select cobrado::text, saldo::text from public.resumen_ventas_taller",
        )
      ).rows,
      [{ cobrado: "40.00", saldo: "78.00" }],
    );
    const indicadores = await db.query(
      "select public.indicadores_ventas_taller() as resumen",
    );
    assert.deepEqual(indicadores.rows, [
      {
        resumen: {
          ventas_mes: 118,
          ventas_mes_anterior: 0,
          ventas_anio: 118,
          cobros_mes: 40,
          saldo_pendiente: 78,
        },
      },
    ]);
    await cobrar(idFinal, "78.00");
    assert.deepEqual(
      (
        await db.query(
          "select cobrado::text, saldo::text from public.resumen_ventas_taller",
        )
      ).rows,
      [{ cobrado: "118.00", saldo: "0.00" }],
    );
    await usar("mecanico");
    assert.equal(
      (await db.query("select * from public.resumen_ventas_taller")).rows
        .length,
      0,
    );
    await assert.rejects(
      db.query("select public.indicadores_ventas_taller()"),
      /Acceso denegado/,
    );
  } finally {
    await db.close();
  }
});

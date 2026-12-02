import { createAuthFixture } from "./sistema-auth-fixture.ts";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  companyContract,
  productContract,
} from "../src/lib/public-contract.ts";

test("migraciones, importación idempotente y contrato público", async () => {
  const db = await PGlite.create();
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const file of (await readdir("supabase/migrations"))
      .filter((name) => name.endsWith(".sql"))
      .sort()) {
      await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
    }
    const product = {
      legacy_id: "inventario-fixture",
      slug: "filtro-prueba",
      nombre: "Filtro de prueba",
      categoria: "Filtros",
      marca: "Prueba",
      descripcion: "",
      unidad: "UND",
      tipo: "almacenable",
      activo: true,
      costo: 13,
      precio_minorista: 25,
      proveedor_legacy_id: "privado",
    };
    const payload = {
      empresa: {
        legacy_id: "config-empresa",
        nombre: "Empresa de prueba",
        nombre_comercial: "Prueba",
        ruc: "20000000000",
        direccion: "Dirección de prueba",
        ciudad: "Ciudad",
        telefono: "+51 900 000 000",
        whatsapp: "51900000000",
        email: "contacto@example.test",
        eslogan: "Prueba",
        rubro: "Taller",
      },
      productos: [
        product,
        { ...product, legacy_id: "saldo-cero", slug: "saldo-cero" },
        {
          ...product,
          legacy_id: "servicio",
          slug: "servicio-prueba",
          tipo: "servicio",
        },
      ],
      existencias: [
        {
          legacy_id: "s1",
          producto_legacy_id: "inventario-fixture",
          almacen_legacy_id: "a1",
          fisico: 3,
        },
        {
          legacy_id: "s2",
          producto_legacy_id: "inventario-fixture",
          almacen_legacy_id: "a2",
          fisico: -1,
        },
        {
          legacy_id: "s3",
          producto_legacy_id: "saldo-cero",
          almacen_legacy_id: "a1",
          fisico: 0,
        },
        {
          legacy_id: "s4",
          producto_legacy_id: "servicio",
          almacen_legacy_id: "a1",
          fisico: 5,
        },
      ],
    };
    await db.exec("set role service_role;");
    for (let i = 0; i < 2; i++) {
      await db.query("select public.importar_catalogo_legacy($1::jsonb)", [
        JSON.stringify(payload),
      ]);
    }
    assert.deepEqual(
      (await db.query("select count(*)::int as count from public.existencias"))
        .rows,
      [{ count: 4 }],
    );
    await db.exec(
      "insert into public.solicitudes_cita(nombre,telefono,placa,servicio,fecha) values ('Prueba','900000000','ZZZ-000','grua','2099-01-01');",
    );
    await assert.rejects(
      db.query("select * from public.solicitudes_cita"),
      /permission denied/,
    );
    for (const role of ["anon", "authenticated"]) {
      await db.exec("reset role; set role " + role);
      for (const table of [
        "empresa",
        "productos",
        "existencias",
        "solicitudes_cita",
      ]) {
        await assert.rejects(
          db.query("select * from public." + table),
          /permission denied/,
        );
      }
      await assert.rejects(
        db.query("select public.importar_catalogo_legacy('{}'::jsonb)"),
        /permission denied/,
      );
      await assert.rejects(
        db.query("update public.empresa_publica set nombre = ''"),
        /permission denied/,
      );
      await assert.rejects(
        db.query("insert into public.solicitudes_cita default values"),
        /permission denied/,
      );
    }
    await assert.rejects(
      db.query("select * from public.catalogo_publico"),
      /permission denied/,
    );
    await db.exec("reset role; set role anon;");
    await assert.rejects(
      db.query("select * from public.catalogo_publico"),
      /permission denied/,
    );
    const company = (await db.query("select * from public.empresa_publica"))
      .rows;
    await db.exec("reset role;");
    const catalog = (await db.query("select * from public.catalogo_publico"))
      .rows;
    assert.equal(catalog.length, 1);
    assert.equal(productContract.parse(catalog[0]).slug, "filtro-prueba");
    assert.equal(company.length, 1);
    assert.equal(companyContract.parse(company[0]).nombre, "Empresa de prueba");
    await assert.rejects(
      db.query("select costo from public.catalogo_publico"),
      /does not exist/,
    );
    await db.exec("reset role; set role service_role;");
    const next = {
      ...payload,
      existencias: payload.existencias.filter((row) => row.legacy_id !== "s1"),
    };
    const reimport = await db.query<{result:{apertura_previamente_cerrada:boolean;diferencias:unknown[]}}>("select public.importar_catalogo_legacy($1::jsonb) as result", [JSON.stringify(next)]);
    assert.equal(reimport.rows[0].result.apertura_previamente_cerrada, true);
    assert.equal(reimport.rows[0].result.diferencias.length, 1);
    await db.exec("reset role;");
    assert.equal((await db.query("select * from public.catalogo_publico")).rows.length,1);
    assert.deepEqual((await db.query("select count(*)::int as count from public.movimientos_kardex")).rows,[{count:4}]);
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { normalizarDocumentoCliente } from "../src/lib/sistema/documentos-cliente.ts";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("registra vehículos reutilizando documentos locales y conserva fichas históricas ambiguas", async () => {
  const db = await PGlite.create();
  const vendedor = "00000000-0000-4000-8000-000000000031";
  const caja = "00000000-0000-4000-8000-000000000032";
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const file of [
      "20261201005118_solicitudes_cita.sql",
      "20261201005120_catalogo_empresa.sql",
      "20261202040628_0_sistema_acceso.sql",
      "20261202040630_0_taller.sql",
    ]) {
      await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
    }
    for (const [id, rol] of [
      [vendedor, "vendedor"],
      [caja, "caja"],
    ]) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles(id,nombre,rol,debe_cambiar_password) values ($1,'Prueba',$2,false)",
        [id, rol],
      );
    }
    const historical = await db.query<{ id: string }>(
      "insert into public.clientes(nombre,documento) values ('Ficha histórica','D.N.I. 01.234.567') returning id",
    );
    const propietario = historical.rows[0].id;
    await db.exec(
      await readFile(
        "supabase/migrations/20261203000300_reutilizar_propietario.sql",
        "utf8",
      ),
    );

    async function as(id: string) {
      await db.exec("reset role; set role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [
        id,
      ]);
    }
    const registrar = (
      placa: string,
      documento: string,
      nombre = "",
      cliente_id = "",
    ) =>
      db.query<{ id: string }>(
        "select public.registrar_vehiculo($1::jsonb) as id",
        [
          JSON.stringify({
            placa,
            documento,
            nombre,
            cliente_id,
            marca: "Marca",
            modelo: "Modelo",
            kilometraje: 0,
          }),
        ],
      );

    await as(vendedor);
    assert.equal(normalizarDocumentoCliente("D.N.I. 01.234.567"), "01234567");
    assert.equal(
      normalizarDocumentoCliente("RUC: 20-1234-56789"),
      "20123456789",
    );
    assert.equal(normalizarDocumentoCliente("CE 01.234.567"), null);
    await registrar("PRU001", "01234567", "Nombre alterno");
    await registrar("PRU002", "DNI: 01 234 567");
    const linked = await db.query<{ cliente_id: string }>(
      "select cliente_id from public.vehiculos order by placa",
    );
    assert.deepEqual(
      linked.rows.map(({ cliente_id }) => cliente_id),
      [propietario, propietario],
    );
    assert.deepEqual(
      (
        await db.query(
          "select nombre,documento,documento_normalizado from public.clientes",
        )
      ).rows,
      [
        {
          nombre: "Ficha histórica",
          documento: "D.N.I. 01.234.567",
          documento_normalizado: "01234567",
        },
      ],
    );
    await registrar("PRU003", "RUC: 20-1234-56789", "Empresa de prueba");
    await registrar("PRU004", "20123456789");
    assert.equal(
      (await db.query("select * from public.clientes")).rows.length,
      2,
    );
    await assert.rejects(
      registrar("PRU004", "22334455", "Alta duplicada"),
      /duplicate key/,
    );
    assert.equal(
      (await db.query("select * from public.clientes")).rows.length,
      2,
    );

    await db.exec("reset role");
    await db.exec(
      "insert into public.clientes(nombre,documento,activo) values ('Duplicado previo','01234567',true), ('Propietario inactivo','12344321',false)",
    );
    await as(vendedor);
    await assert.rejects(registrar("PRU005", "01234567"), { code: "SF001" });
    await registrar("PRU005", "", "", propietario);
    await assert.rejects(registrar("PRU006", "12344321"), { code: "SF002" });
    await assert.rejects(registrar("PRU007", "12345432"), { code: "SF003" });

    await as(caja);
    await assert.rejects(
      registrar("PRU008", "01234567"),
      /Operación no autorizada/,
    );
  } finally {
    await db.close();
  }
});

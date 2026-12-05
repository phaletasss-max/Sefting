import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  documentoXml,
  type DocumentoServicio,
} from "../src/lib/sistema/facturacion.ts";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import { aprobarCalidadSql } from "./taller-fixture.ts";

test("flujo transaccional del taller y aislamiento del mecánico", async () => {
  const db = await PGlite.create();
  const ids = {
    admin: "00000000-0000-4000-8000-000000000021",
    mecanico: "00000000-0000-4000-8000-000000000022",
    otro: "00000000-0000-4000-8000-000000000023",
  };
  try {
    await db.exec(
      "create role anon;create role authenticated;create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const file of (await readdir("supabase/migrations"))
      .filter((n) => n.endsWith(".sql"))
      .sort())
      await db.exec(await readFile("supabase/migrations/" + file, "utf8"));
    for (const [rol, id] of Object.entries(ids)) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles(id,nombre,rol,debe_cambiar_password) values($1,'Usuario de prueba',$2,false)",
        [id, rol === "admin" ? "admin" : "mecanico"],
      );
    }
    async function as(id: string, aal = "aal2") {
      await db.exec("reset role;set role authenticated");
      await db.query(
        "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
        [id, JSON.stringify({ aal })],
      );
    }
    async function rpc(name: string, p: object) {
      const result = await db.query<{ id: string }>(
        `select public.${name}($1::jsonb) as id`,
        [JSON.stringify(p)],
      );
      return result.rows[0].id;
    }
    await as(ids.admin);
    const guardarCierre = (ventas: string) =>
      db.query<{ resultado: string }>(
        `insert into public.resultados_mensuales (mes, ventas_netas, costo_ventas, gastos_operativos)
       values ('2026-12-01', $1, 300.10, 200.40)
       on conflict (mes) do update set ventas_netas = excluded.ventas_netas
       returning resultado_operativo::text as resultado`,
        [ventas],
      );
    assert.equal((await guardarCierre("1000.50")).rows[0].resultado, "500.00");
    assert.equal((await guardarCierre("400.00")).rows[0].resultado, "-100.50");
    await as(ids.mecanico);
    assert.equal(
      (await db.query("select * from public.resultados_mensuales")).rows.length,
      0,
    );
    await assert.rejects(guardarCierre("1000.00"), /row-level security/);
    await as(ids.admin);
    const vehiculo = await rpc("registrar_vehiculo", {
      cliente_id: "",
      nombre: "Cliente ficticio",
      placa: "ZZZ-010",
      marca: "Prueba",
      modelo: "Demostración",
      kilometraje: 100,
    });
    const visita = await rpc("ingresar_visita", {
      vehiculo_id: vehiculo,
      kilometraje: 120,
      combustible: "1/2",
    });
    const documentoId = "00000000-0000-4000-8000-000000000029";
    const registrarDocumento = (tipo = "constancia", documento = "") =>
      db.query(
        "select public.registrar_documento_servicio($1,$2,$3,$4,$5,$6,100.25,18.05)",
        [
          documentoId,
          visita,
          tipo,
          "Cliente & Asociados",
          documento,
          "Revisión <motor>",
        ],
      );
    await assert.rejects(
      registrarDocumento("factura", "123"),
      /check constraint/,
    );
    await registrarDocumento();
    await registrarDocumento();
    const documentos = await db.query<DocumentoServicio>(
      "select * from public.documentos_servicio",
    );
    assert.equal(documentos.rows.length, 1);
    assert.equal(Number(documentos.rows[0].total), 118.3);
    assert.match(documentoXml(documentos.rows[0]), /Cliente &amp; Asociados/);
    assert.match(documentoXml(documentos.rows[0]), /Revisión &lt;motor&gt;/);
    assert.match(documentoXml(documentos.rows[0]), /<Total>118.30<\/Total>/);
    await as(ids.admin, "aal1");
    await assert.rejects(registrarDocumento(), /Acceso denegado/);
    await as(ids.otro, "aal1");
    await assert.rejects(registrarDocumento(), /Acceso denegado/);
    assert.deepEqual(
      (await db.query("select * from public.documentos_servicio")).rows,
      [],
    );
    await as(ids.admin);
    await assert.rejects(
      rpc("ingresar_visita", { vehiculo_id: vehiculo, kilometraje: 123 }),
      /duplicate key/,
    );
    await assert.rejects(
      rpc("avanzar_visita", { id: visita, estado: "listo" }),
      /Transición inválida/,
    );
    await rpc("avanzar_visita", {
      id: visita,
      estado: "cotizado",
      descripcion: "Afinamiento",
      subtotal: 50,
    });
    await rpc("avanzar_visita", { id: visita, estado: "aprobado" });
    await rpc("avanzar_visita", {
      id: visita,
      estado: "en_proceso",
      operador_id: ids.mecanico,
      instrucciones: "Revisar y ajustar componentes",
      garantia_dias: 30,
    });
    await as(ids.otro, "aal1");
    assert.deepEqual(
      (await db.query("select * from public.ordenes_trabajo")).rows,
      [],
    );
    await assert.rejects(
      rpc("avanzar_visita", { id: visita, estado: "listo" }),
      /no autorizada/,
    );
    await as(ids.mecanico, "aal1");
    const orders = (await db.query("select * from public.ordenes_trabajo"))
      .rows;
    assert.equal(orders.length, 1);
    assert(
      !Object.keys(orders[0] as object).some((key) =>
        /precio|subtotal|costo|margen|total/.test(key),
      ),
    );
    assert.deepEqual(
      (await db.query("select * from public.cotizaciones")).rows,
      [],
    );
    assert.deepEqual(
      (await db.query("select * from public.clientes")).rows,
      [],
    );
    // PT-23.1: el mecánico no termina la orden; la termina el control de calidad aprobado.
    await assert.rejects(
      rpc("avanzar_visita", { id: visita, estado: "listo" }),
      /control de calidad/,
    );
    await as(ids.admin);
    await db.query(aprobarCalidadSql, [visita]);
    await assert.rejects(
      rpc("avanzar_visita", {
        id: visita,
        estado: "entregado",
        kilometraje: 90,
      }),
      /Kilometraje inválido/,
    );
    assert.deepEqual((await db.query("select tipo from public.actas")).rows, [
      { tipo: "ingreso" },
    ]);
    // Trabajo cobrable sin venta: no se entrega sin la autorización del administrador.
    await assert.rejects(
      rpc("avanzar_visita", {
        id: visita,
        estado: "entregado",
        kilometraje: 132,
      }),
      /Registra la venta del servicio/,
    );
    const autorizar = (motivo: string) =>
      db.query("select public.autorizar_entrega($1,$2)", [visita, motivo]);
    await as(ids.mecanico, "aal1");
    await assert.rejects(
      autorizar("Cliente de flota"),
      /Solo el administrador/,
    );
    await as(ids.admin);
    await assert.rejects(autorizar("ok"), /motivo de la autorización/);
    await autorizar("Cliente de flota con crédito a 15 días");
    await assert.rejects(autorizar("Otra vez"), /no necesita autorización/);
    await rpc("avanzar_visita", {
      id: visita,
      estado: "entregado",
      kilometraje: 132,
      observaciones: "Entrega de prueba",
    });
    assert.deepEqual(
      (await db.query("select estado from public.visitas")).rows,
      [{ estado: "entregado" }],
    );
    assert.deepEqual(
      (await db.query("select igv::text,total::text from public.cotizaciones"))
        .rows,
      [{ igv: "9.00", total: "59.00" }],
    );
    assert.deepEqual(
      (await db.query("select tipo from public.actas order by tipo")).rows,
      [{ tipo: "ingreso" }, { tipo: "salida" }],
    );
    assert.equal(
      (
        await db.query<{ dias: number }>(
          "select (garantia_hasta - (now() at time zone 'America/Lima')::date)::int as dias from public.ordenes_trabajo",
        )
      ).rows[0].dias,
      30,
    );
    const schedule =
      "select public.programar_mantenimiento($1,'Cambio de aceite', $2, null) as id";
    await assert.rejects(
      db.query(schedule, [visita, 132]),
      /debe ser posterior/,
    );
    const reminder = await db.query<{ id: string }>(schedule, [visita, 5000]);
    const record = reminder.rows[0].id;
    await as(ids.mecanico, "aal1");
    assert.deepEqual(
      (await db.query("select * from public.mantenimientos")).rows,
      [],
    );
    await assert.rejects(
      db.query("select public.resolver_mantenimiento($1,'atendido')", [record]),
      /no autorizada/,
    );
    await as(ids.admin);
    await db.query("select public.resolver_mantenimiento($1,'atendido')", [
      record,
    ]);
    assert.deepEqual(
      (await db.query("select estado,proximo_km from public.mantenimientos"))
        .rows,
      [{ estado: "atendido", proximo_km: 5000 }],
    );
    await assert.rejects(
      db.query("select public.resolver_mantenimiento($1,'anulado')", [record]),
      /no disponible/,
    );
  } finally {
    await db.close();
  }
});

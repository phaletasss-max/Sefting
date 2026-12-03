import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import { importFixture } from "./erp-fixture.ts";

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
    await db.exec("set role service_role");
    await db.query("select public.importar_catalogo_legacy($1::jsonb)",[JSON.stringify(importFixture)]);
    await db.exec("reset role");
    const product=(await db.query<{id:string}>("select id from public.productos where legacy_id='p'")).rows[0].id;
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
    await assert.rejects(
      rpc("ingresar_visita", { vehiculo_id: vehiculo, kilometraje: 123 }),
      /duplicate key/,
    );
    await assert.rejects(
      rpc("avanzar_visita", { id: visita, estado: "listo" }),
      /Transición inválida/,
    );
    const quote=await rpc("guardar_cotizacion_erp", {visita_id:visita,descripcion:"Afinamiento",items:[{producto_id:product,cantidad:1,descuento_pct:0}]});
    await db.query("select public.estado_cotizacion_erp($1,'enviar')",[quote]);
    await db.query("select public.estado_cotizacion_erp($1,'aprobar')",[quote]);
    const order=(await db.query<{id:string}>("select public.convertir_cotizacion_orden($1,$2,'Revisar y ajustar componentes',30) as id",[quote,ids.mecanico])).rows[0].id;
    assert.equal((await db.query<{id:string}>("select public.convertir_cotizacion_orden($1,$2,'Reintento',30) as id",[quote,ids.mecanico])).rows[0].id,order);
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
    assert.deepEqual((await db.query("select nombre,cantidad::text from public.materiales_orden")).rows,[{nombre:"Filtro",cantidad:"1.0000"}]);
    assert.deepEqual((await db.query("select * from public.cotizacion_items")).rows,[]);
    await assert.rejects(db.query("select precio_unitario from public.orden_trabajo_items"),/does not exist/);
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
    await assert.rejects(db.query("select public.iniciar_orden_erp($1)",[order]),/Cierra el acta de ingreso/);
    await as(ids.admin);
    await db.query("select public.guardar_configuracion_erp(18,0,15,false,false,false)");
    await as(ids.mecanico,"aal1");
    await db.query("select public.iniciar_orden_erp($1)",[order]);
    await rpc("avanzar_visita", { id: visita, estado: "listo" });
    await as(ids.admin);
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

    const segundaVisita = await rpc("ingresar_visita", {
      vehiculo_id: vehiculo,
      kilometraje: 160,
      combustible: "1/2",
    });
    assert.notEqual(segundaVisita, visita);
    assert.deepEqual(
      (await db.query("select estado from public.visitas where id in ($1,$2) order by estado", [visita, segundaVisita])).rows,
      [{ estado: "entregado" }, { estado: "ingresado" }],
    );
  } finally {
    await db.close();
  }
});

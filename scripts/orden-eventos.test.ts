import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, prepararTaller } from "./taller-fixture.ts";

type Evento = {
  tipo: string;
  anterior: string | null;
  nuevo: string | null;
  detalle: string;
  actor: string | null;
};

test("PT-21.4: cada cambio de la orden queda en su línea de tiempo con usuario y hora", async () => {
  const { db, como, filas, ingresar, avanzar, orden } = await prepararTaller();
  const eventos = (ot: string) =>
    filas<Evento>(
      "select tipo, estado_anterior as anterior, estado_nuevo as nuevo, detalle, actor_id::text as actor from public.ot_eventos where orden_id=$1 order by registrado, secuencia",
      [ot],
    );
  try {
    const visita = await ingresar();
    const ot = await orden(visita);
    await como("vendedor");
    await db.query("select public.cambiar_estado_ot($1,'en_diagnostico',$2)", [
      ot,
      "Revisión con escáner",
    ]);
    await avanzar(visita, "cotizado", {
      descripcion: "Cambio de bomba de agua",
      subtotal: "250",
    });
    await avanzar(visita, "aprobado");
    await avanzar(visita, "en_proceso", {
      operador_id: ids.mecanico,
      instrucciones: "Cambiar bomba de agua",
      garantia_dias: 30,
    });
    const venta = (
      await filas<{ id: string }>(
        "select public.crear_venta_taller($1,$2)::text as id",
        [
          visita,
          JSON.stringify([
            {
              tipo: "servicio",
              descripcion: "Cambio de bomba de agua",
              cantidad: "1",
              precio: "250",
            },
          ]),
        ],
      )
    )[0].id;
    await como("caja");
    await db.query(
      "select public.registrar_cobro_taller(gen_random_uuid(),$1,100,'efectivo',null)",
      [venta],
    );
    await como("mecanico");
    await db.query("select public.agregar_nota_ot($1,$2)", [
      ot,
      "Se encontró la faja desgastada",
    ]);
    await assert.rejects(
      db.query("select public.agregar_nota_ot($1,'x')", [ot]),
      /nota de 2 a 500/,
    );
    await como("otro");
    await assert.rejects(
      db.query("select public.agregar_nota_ot($1,'Nota ajena')", [ot]),
      /Acceso denegado/,
    );
    await como("caja");
    await assert.rejects(
      db.query("select public.agregar_nota_ot($1,'Nota de caja')", [ot]),
      /Acceso denegado/,
    );

    await como("admin");
    const todos = await eventos(ot);
    const resumen = todos.map((e) => [e.tipo, e.nuevo, e.actor]);
    assert.deepEqual(resumen.slice(0, 3), [
      ["apertura", "pendiente", ids.vendedor],
      ["acta", null, ids.vendedor],
      ["estado", "en_diagnostico", ids.vendedor],
    ]);
    assert.equal(todos[2].detalle, "Revisión con escáner");
    assert.equal(todos[2].anterior, "pendiente");
    const tipos = todos.map((e) => e.tipo);
    for (const tipo of ["cotizacion", "asignacion", "cobro", "nota"] as const)
      assert.ok(tipos.includes(tipo), tipo);
    assert.ok(
      todos.some(
        (e) =>
          e.tipo === "estado" &&
          e.nuevo === "en_reparacion" &&
          e.anterior === "esperando_aprobacion",
      ),
    );
    assert.ok(
      todos.some(
        (e) =>
          e.tipo === "cobro" &&
          e.detalle === "Cobro S/ 100.00 (efectivo)" &&
          e.actor === ids.caja,
      ),
    );

    // El mecánico ve su línea de tiempo sin cotizaciones ni cobros.
    await como("mecanico");
    const vistos = (await eventos(ot)).map((e) => e.tipo);
    assert.ok(vistos.includes("nota"));
    assert.ok(!vistos.includes("cobro") && !vistos.includes("cotizacion"));
    await como("otro");
    assert.equal((await eventos(ot)).length, 0);

    await como("caja");
    assert.deepEqual(
      await filas("select nombre from public.nombres_actores_ot($1)", [
        [ids.vendedor, ids.otro],
      ]),
      [{ nombre: "Perfil vendedor" }],
    );
    // Inmutable: ni el cliente ni la base editan o borran eventos.
    await como("admin");
    await assert.rejects(
      db.query("delete from public.ot_eventos"),
      /permission denied/,
    );
    await db.exec("reset role");
    await assert.rejects(
      db.query("update public.ot_eventos set detalle='x'"),
      /no se modifica ni se borra/,
    );
    await assert.rejects(
      db.query("delete from public.ot_eventos"),
      /no se modifica ni se borra/,
    );
  } finally {
    await db.close();
  }
});

test("PT-21.4: las órdenes anteriores reciben sus hechos conocidos, sin usuario", async () => {
  const t = await prepararTaller("20261207020400");
  try {
    const visita = await t.ingresar();
    await t.avanzar(visita, "cotizado", {
      descripcion: "Alineamiento",
      subtotal: 60,
    });
    await t.resto();
    await t.como("admin");
    const hechos = await t.filas<{
      tipo: string;
      historico: boolean;
      actor: string | null;
    }>(
      "select tipo, historico, actor_id::text as actor from public.ot_eventos order by registrado, tipo",
    );
    assert.deepEqual(hechos.map((h) => h.tipo).sort(), [
      "acta",
      "apertura",
      "cotizacion",
      "estado",
    ]);
    assert.ok(hechos.every((h) => h.historico && h.actor === null));
  } finally {
    await t.db.close();
  }
});

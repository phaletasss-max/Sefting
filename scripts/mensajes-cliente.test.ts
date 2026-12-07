import assert from "node:assert/strict";
import { test } from "node:test";
import { prepararTaller } from "./taller-fixture.ts";

test("PT-26.2: el envío por WhatsApp queda registrado en la orden sin guardar el texto", async () => {
  const { db, como, uno, filas, ingresar, orden } = await prepararTaller();
  try {
    const visita = await ingresar();
    const ot = (await orden(visita))!;
    const registrar = (plantilla: string, canal = "whatsapp") =>
      db.query("select public.registrar_mensaje_orden_erp($1,$2,$3)", [
        ot,
        plantilla,
        canal,
      ]);

    for (const rol of ["mecanico", "caja"] as const) {
      await como(rol);
      await assert.rejects(registrar("avance"), /Acceso denegado/);
    }
    await como("vendedor");
    await assert.rejects(registrar("otra"), /Plantilla no encontrada/);
    await assert.rejects(registrar("avance", "sms"), /Canal inválido/);
    await assert.rejects(
      db.query(
        "select public.registrar_mensaje_orden_erp($1,'avance','whatsapp')",
        ["00000000-0000-4000-8000-00000000ffff"],
      ),
      /Orden de trabajo no encontrada/,
    );
    await registrar("vehiculo_recibido");
    await registrar("avance");
    await assert.rejects(
      db.query("update public.mensajes_cliente set canal='correo'"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("delete from public.mensajes_cliente"),
      /permission denied/,
    );

    const lista = await filas<{ plantilla: string; cliente: boolean }>(
      "select m.plantilla, m.cliente_id=o.cliente_id as cliente from public.mensajes_cliente m join public.ordenes_trabajo o on o.id=m.orden_id where m.orden_id=$1 order by m.registrado, m.plantilla",
      [ot],
    );
    assert.deepEqual(lista.map((m) => m.plantilla).sort(), [
      "avance",
      "vehiculo_recibido",
    ]);
    assert.ok(lista.every((m) => m.cliente));
    const eventos = await filas<{ detalle: string }>(
      "select detalle from public.ot_eventos where orden_id=$1 and detalle like 'Mensaje %' order by registrado",
      [ot],
    );
    assert.deepEqual(eventos.map((e) => e.detalle).sort(), [
      "Mensaje «Avance del trabajo» enviado por WhatsApp",
      "Mensaje «Vehículo recibido» enviado por WhatsApp",
    ]);
    await como("mecanico");
    assert.equal(
      await uno("select count(*)::int r from public.mensajes_cliente"),
      0,
    );
  } finally {
    await db.close();
  }
});


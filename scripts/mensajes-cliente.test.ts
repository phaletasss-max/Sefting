import assert from "node:assert/strict";
import { test } from "node:test";
import { prepararTaller } from "./taller-fixture.ts";

test("PT-26.2: el intento de apertura de WhatsApp queda registrado sin confirmar envío en la orden sin guardar el texto", async () => {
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
    await assert.rejects(registrar("avance", "correo"), /Canal inválido/);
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
    assert.equal(
      await uno(
        "select count(*)::int r from public.mensajes_cliente where orden_id=$1 and estado_envio='no_confirmado'",
        [ot],
      ),
      2,
    );
    await assert.rejects(
      db.query("update public.mensajes_cliente set estado_envio='entregado'"),
      /permission denied/,
    );
    const eventos = await filas<{ detalle: string }>(
      "select detalle from public.ot_eventos where orden_id=$1 and detalle like 'Mensaje %' order by registrado",
      [ot],
    );
    assert.deepEqual(eventos.map((e) => e.detalle).sort(), [
      "Mensaje «Avance del trabajo» — intento de apertura de WhatsApp (envío no confirmado)",
      "Mensaje «Vehículo recibido» — intento de apertura de WhatsApp (envío no confirmado)",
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

test("PT-17.2: lista diaria de mantenimientos por avisar y registro del recordatorio", async () => {
  const { db, como, uno, filas, vehiculo } = await prepararTaller();
  try {
    const programar = async (km: number | null, dias: number | null) => {
      const v = (await vehiculo())!;
      await como("vendedor");
      const m = await uno<string>(
        "select public.programar_mantenimiento_vehiculo($1,null,'Cambio de aceite',$2,case when $3::int is null then null else (now() at time zone 'America/Lima')::date+$3::int end)::text r",
        [v, km, dias],
      );
      return { v, m: m! };
    };
    const pronto = await programar(null, 3);
    const lejos = await programar(null, 30);
    const porKm = await programar(1500, null);
    await db.exec("reset role");
    await db.query("update public.vehiculos set kilometraje=2000 where id=$1", [
      porKm.v,
    ]);
    await db.query(
      "update public.clientes set whatsapp='51987654321' where id=(select cliente_id from public.vehiculos where id=$1)",
      [pronto.v],
    );

    const lista = () =>
      filas<{
        mantenimiento_id: string;
        dias: number | null;
        whatsapp: string | null;
        ultimo_aviso: string | null;
      }>("select * from public.mantenimientos_por_avisar_erp(7)");
    await como("caja");
    await assert.rejects(lista(), /Acceso denegado/);
    await assert.rejects(
      db.query(
        "select public.registrar_aviso_mantenimiento_erp($1,'whatsapp')",
        [pronto.m],
      ),
      /Acceso denegado/,
    );
    await como("vendedor");
    await assert.rejects(
      db.query("select * from public.mantenimientos_por_avisar_erp(61)"),
      /entre 0 y 60/,
    );
    const antes = await lista();
    const ids = antes.map((f) => f.mantenimiento_id);
    assert.ok(ids.includes(pronto.m) && ids.includes(porKm.m));
    assert.ok(!ids.includes(lejos.m));
    const fila = antes.find((f) => f.mantenimiento_id === pronto.m)!;
    assert.equal(fila.dias, 3);
    assert.equal(fila.whatsapp, "51987654321");
    assert.equal(fila.ultimo_aviso, null);

    await assert.rejects(
      db.query("select public.registrar_aviso_mantenimiento_erp($1,'sms')", [
        pronto.m,
      ]),
      /Canal inválido/,
    );
    await db.query(
      "select public.registrar_aviso_mantenimiento_erp($1,'whatsapp')",
      [pronto.m],
    );
    await assert.rejects(
      db.query(
        "select public.registrar_aviso_mantenimiento_erp($1,'correo')",
        [pronto.m],
      ),
      /Canal inválido/,
    );
    assert.equal(
      await uno(
        "select estado_envio r from public.mensajes_cliente where mantenimiento_id=$1",
        [pronto.m],
      ),
      "no_confirmado",
    );
    const despues = await lista();
    assert.notEqual(
      despues.find((f) => f.mantenimiento_id === pronto.m)!.ultimo_aviso,
      null,
    );
    assert.equal(
      await uno(
        "select plantilla r from public.mensajes_cliente where mantenimiento_id=$1",
        [pronto.m],
      ),
      "recordatorio_mantenimiento",
    );
    await db.exec("reset role");
    await db.query(
      "update public.mantenimientos set estado='atendido' where id=$1",
      [porKm.m],
    );
    await como("admin");
    await assert.rejects(
      db.query(
        "select public.registrar_aviso_mantenimiento_erp($1,'whatsapp')",
        [porKm.m],
      ),
      /Solo se avisa un mantenimiento programado/,
    );
    assert.ok(!(await lista()).some((f) => f.mantenimiento_id === porKm.m));
  } finally {
    await db.close();
  }
});

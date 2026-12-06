import assert from "node:assert/strict";
import { test } from "node:test";
import { prepararTaller } from "./taller-fixture.ts";

test("PT-23.1: la orden no queda terminada sin el control de calidad completo y firmado", async () => {
  const { db, como, uno, filas, ingresar, enReparacion, orden, avanzar } =
    await prepararTaller();
  const puntos = async () =>
    filas<{ id: string; descripcion: string }>(
      "select id::text,descripcion from public.control_calidad_puntos where activo order by orden",
    );
  const controlar = (
    ot: string,
    items: object[],
    firma: boolean | null = true,
    observacion: string | null = null,
  ) =>
    uno<string>("select public.registrar_control_calidad($1,$2,$3,$4) as r", [
      ot,
      JSON.stringify(items),
      observacion,
      firma,
    ]);
  const estado = (ot: string) =>
    uno<string>("select estado as r from public.ordenes_trabajo where id=$1", [
      ot,
    ]);
  try {
    const visita = await ingresar();
    const ot = await orden(visita);
    await enReparacion(visita);
    const lista = await puntos();
    assert.equal(lista.length, 8);
    const todos = (ok = true) =>
      lista.map((p) => ({ punto_id: p.id, ok, nota: ok ? null : "Falla" }));

    // Sin control no se termina, por ningún camino.
    await como("mecanico");
    await assert.rejects(
      avanzar(visita, "listo"),
      /control de calidad completo y firmado/,
    );
    await db.query(
      "select public.cambiar_estado_ot($1,'control_calidad',null)",
      [ot],
    );
    await como("vendedor");
    await assert.rejects(
      db.query("select public.cambiar_estado_ot($1,'terminado',null)", [ot]),
      /control de calidad completo y firmado/,
    );

    // Permisos y validaciones.
    await como("mecanico");
    await assert.rejects(
      controlar(ot, todos()),
      /Solo administración o ventas/,
    );
    await como("caja");
    await assert.rejects(
      controlar(ot, todos()),
      /Solo administración o ventas/,
    );
    await como("vendedor");
    await assert.rejects(controlar(ot, todos(), false), /firma/);
    await assert.rejects(controlar(ot, todos(), null), /firma/);
    await assert.rejects(
      controlar(ot, todos().slice(1)),
      /Completa todos los puntos/,
    );
    await assert.rejects(
      controlar(ot, [...todos().slice(1), { punto_id: lista[1].id, ok: true }]),
      /Completa todos los puntos/,
    );
    const sinNota = todos();
    sinNota[2] = { punto_id: lista[2].id, ok: false, nota: null };
    await assert.rejects(controlar(ot, sinNota), /Describe qué falla/);

    // Un punto que falla devuelve la orden a reparación con lo que hay que corregir.
    const falla = todos();
    falla[0] = { punto_id: lista[0].id, ok: false, nota: "Falta ajustar" };
    assert.equal(await controlar(ot, falla), "rechazado");
    assert.equal(await estado(ot), "en_reparacion");
    assert.ok(
      (
        await filas<{ detalle: string }>(
          "select detalle from public.ot_eventos where orden_id=$1",
          [ot],
        )
      ).some((e) => e.detalle.includes("Corregir: " + lista[0].descripcion)),
    );

    // Todo conforme: la orden queda terminada y la visita lista.
    assert.equal(
      await controlar(ot, todos(), true, "Todo en orden"),
      "aprobado",
    );
    assert.equal(await estado(ot), "terminado");
    assert.equal(
      await uno("select estado as r from public.visitas where id=$1", [visita]),
      "listo",
    );
    const controles = await filas<{
      resultado: string;
      firmante_nombre: string;
    }>(
      "select resultado,firmante_nombre from public.ot_controles_calidad where orden_id=$1 order by registrado",
      [ot],
    );
    assert.deepEqual(
      controles.map((c) => c.resultado),
      ["rechazado", "aprobado"],
    );
    assert.ok(controles[1].firmante_nombre);
    await assert.rejects(controlar(ot, todos()), /no está lista/);
    // Los controles no se modifican ni se borran.
    await db.exec("reset role");
    await assert.rejects(
      db.query("update public.ot_controles_calidad set resultado='aprobado'"),
      /no se modifica|inmutable|no se puede/i,
    );
    await como("vendedor");
    await assert.rejects(
      db.query("delete from public.ot_controles_calidad"),
      /permission denied/,
    );

    // Plantilla: solo administración la edita y queda al menos un punto activo.
    await assert.rejects(
      uno("select public.guardar_punto_calidad(null,'Luces',1,true) as r"),
      /Solo administración/,
    );
    await como("admin");
    await assert.rejects(
      uno("select public.guardar_punto_calidad(null,'Lu',1,true) as r"),
      /Escribe el punto/,
    );
    await assert.rejects(
      uno(
        "select public.guardar_punto_calidad(null,'niveles de fluidos correctos',1,true) as r",
      ),
      /ya existe/,
    );
    const nuevo = await uno<string>(
      "select public.guardar_punto_calidad(null,'Luces y bocina funcionan',9,true)::text as r",
    );
    assert.equal((await puntos()).length, 9);
    await uno(
      "select public.guardar_punto_calidad($1,'Luces y bocina funcionan',9,false) as r",
      [nuevo],
    );
    assert.equal((await puntos()).length, 8);

    // Volver a reparación invalida un control aprobado anterior.
    const v2 = await ingresar();
    const ot2 = await orden(v2);
    await enReparacion(v2);
    await como("vendedor");
    await db.exec("reset role");
    await db.query(
      "update public.ordenes_trabajo set estado='control_calidad' where id=$1",
      [ot2],
    );
    const id = await uno<string>(
      "insert into public.ot_controles_calidad (orden_id,resultado,items,controlado_por,firmante_nombre) select $1,'aprobado','[]',id,nombre from public.perfiles limit 1 returning id::text as r",
      [ot2],
    );
    await db.query(
      "update public.ordenes_trabajo set calidad_aprobada_id=$2 where id=$1",
      [ot2, id],
    );
    await db.query(
      "update public.ordenes_trabajo set estado='en_reparacion' where id=$1",
      [ot2],
    );
    assert.equal(
      await uno(
        "select calidad_aprobada_id as r from public.ordenes_trabajo where id=$1",
        [ot2],
      ),
      null,
    );
  } finally {
    await db.close();
  }
});

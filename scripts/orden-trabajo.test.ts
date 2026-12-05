import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, prepararTaller } from "./taller-fixture.ts";

test("PT-21.1: la orden nace con el ingreso y tiene número correlativo", async () => {
  const { db, como, uno, filas, ingresar, avanzar, orden } =
    await prepararTaller();
  try {
    const primera = await ingresar();
    const segunda = await ingresar("Mantenimiento de 10 000 km");
    await como("admin");
    const ordenes = await filas<{
      visita_id: string;
      numero: number;
      codigo: string;
      motivo_ingreso: string;
      problemas_reportados: string;
      operador_id: string | null;
    }>(
      "select visita_id::text,numero,codigo,motivo_ingreso,problemas_reportados,operador_id from public.ordenes_trabajo order by numero",
    );
    assert.equal(ordenes.length, 2);
    assert.equal(ordenes[0].visita_id, primera);
    assert.equal(ordenes[1].visita_id, segunda);
    assert.equal(ordenes[1].numero, ordenes[0].numero + 1);
    assert.equal(ordenes[0].codigo, "OT-000001");
    assert.equal(ordenes[1].codigo, "OT-000002");
    assert.equal(ordenes[0].motivo_ingreso, "Ruido en la suspensión delantera");
    assert.equal(ordenes[0].problemas_reportados, "Golpeteo al pasar baches");
    assert.equal(ordenes[0].operador_id, null);

    // Validaciones y permisos del ingreso con orden.
    await como("vendedor");
    await assert.rejects(
      db.query("select public.ingresar_visita_ot($1)", [
        { vehiculo_id: primera, kilometraje: 1, motivo_ingreso: "x" },
      ]),
      /motivo de ingreso/,
    );
    for (const rol of ["caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(
        db.query("select public.ingresar_visita_ot($1)", [
          { vehiculo_id: primera, kilometraje: 1, motivo_ingreso: "Revisión" },
        ]),
        /Acceso denegado/,
      );
      await assert.rejects(
        db.query("select public.actualizar_ingreso_ot($1,$2,null)", [
          segunda,
          "Revisión",
        ]),
        /Acceso denegado/,
      );
    }
    await como("vendedor");
    const ot2 = await orden(segunda);
    await db.query("select public.actualizar_ingreso_ot($1,$2,$3)", [
      ot2,
      "Mantenimiento preventivo",
      "",
    ]);
    assert.deepEqual(
      await filas(
        "select motivo_ingreso,problemas_reportados from public.ordenes_trabajo where id=$1",
        [ot2],
      ),
      [
        {
          motivo_ingreso: "Mantenimiento preventivo",
          problemas_reportados: null,
        },
      ],
    );

    // Asignar al mecánico completa la misma orden: no nace otra ni cambia el número.
    await avanzar(primera, "cotizado", {
      descripcion: "Cambio de amortiguadores",
      subtotal: "300",
    });
    await avanzar(primera, "aprobado");
    await avanzar(primera, "en_proceso", {
      operador_id: ids.mecanico,
      instrucciones: "Cambiar amortiguadores delanteros",
      garantia_dias: 90,
    });
    assert.deepEqual(
      await filas(
        "select codigo,operador_id::text,descripcion,garantia_dias from public.ordenes_trabajo where visita_id=$1",
        [primera],
      ),
      [
        {
          codigo: "OT-000001",
          operador_id: ids.mecanico,
          descripcion: "Cambiar amortiguadores delanteros",
          garantia_dias: 90,
        },
      ],
    );
    assert.equal(
      await uno<number>(
        "select count(*)::int as r from public.ordenes_trabajo",
      ),
      2,
    );
    // El mecánico solo ve la orden que tiene asignada.
    await como("mecanico");
    assert.deepEqual(
      (
        await filas<{ codigo: string }>(
          "select codigo from public.ordenes_trabajo",
        )
      ).map((o) => o.codigo),
      ["OT-000001"],
    );
    await como("otro");
    assert.equal(
      (await filas("select codigo from public.ordenes_trabajo")).length,
      0,
    );
    // Nadie escribe directamente en la tabla ni cambia el número.
    await como("admin");
    await assert.rejects(
      db.query("update public.ordenes_trabajo set numero=99"),
      /permission denied/,
    );
    await db.exec("reset role");
    await assert.rejects(
      db.query(
        "update public.ordenes_trabajo set numero=99 where visita_id=$1",
        [primera],
      ),
      /no se puede cambiar/,
    );
    // El vehículo entregado ya no permite corregir el motivo.
    await db.query("update public.visitas set salida=now() where id=$1", [
      segunda,
    ]);
    await como("vendedor");
    await assert.rejects(
      db.query("select public.actualizar_ingreso_ot($1,$2,null)", [
        ot2,
        "Revisión",
      ]),
      /ya se entregó/,
    );
    // Una tercera visita sigue la secuencia sin saltos.
    await ingresar();
    await como("admin");
    assert.deepEqual(
      (
        await filas<{ codigo: string }>(
          "select codigo from public.ordenes_trabajo order by numero",
        )
      ).map((o) => o.codigo),
      ["OT-000001", "OT-000002", "OT-000003"],
    );
  } finally {
    await db.close();
  }
});

test("PT-21.1: las visitas anteriores reciben su orden numerada por fecha de ingreso", async () => {
  const t = await prepararTaller("20261207020100");
  try {
    const { db, como, filas, vehiculo, avanzar } = t;
    const v1 = await vehiculo();
    const v2 = await vehiculo();
    const ingreso = (id: string) =>
      t.uno<string>("select public.ingresar_visita($1)::text as r", [
        { vehiculo_id: id, kilometraje: 1000, combustible: "1/2" },
      ]);
    const reciente = await ingreso(v1);
    const antigua = await ingreso(v2);
    await db.exec("reset role");
    await db.query(
      "update public.visitas set ingreso = now() - interval '3 days' where id=$1",
      [antigua],
    );
    // La reciente ya tenía orden (creada al asignar al mecánico).
    await como("vendedor");
    await avanzar(reciente, "cotizado", {
      descripcion: "Frenos",
      subtotal: 100,
    });
    await avanzar(reciente, "aprobado");
    await avanzar(reciente, "en_proceso", {
      operador_id: ids.mecanico,
      instrucciones: "Cambiar pastillas",
      garantia_dias: 0,
    });
    await t.resto();
    assert.deepEqual(
      await filas(
        "select visita_id::text as visita, codigo, operador_id is not null as asignada from public.ordenes_trabajo order by numero",
      ),
      [
        { visita: antigua, codigo: "OT-000001", asignada: false },
        { visita: reciente, codigo: "OT-000002", asignada: true },
      ],
    );
    const nueva = await t.ingresar();
    assert.equal(
      await t.uno(
        "select codigo as r from public.ordenes_trabajo where visita_id=$1",
        [nueva],
      ),
      "OT-000003",
    );
  } finally {
    await t.db.close();
  }
});

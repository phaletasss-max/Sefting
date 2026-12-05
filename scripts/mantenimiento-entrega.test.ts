import assert from "node:assert/strict";
import { test } from "node:test";
import {
  baseEvidencias,
  datosActa,
  idsEvidencia,
} from "./evidencias-fixture.ts";
import { siguienteMantenimiento } from "../src/lib/sistema/mantenimiento-propuesta.ts";

test("la entrega deja programado el siguiente mantenimiento propuesto por el servicio", async () => {
  assert.deepEqual(
    siguienteMantenimiento.parse({
      mant_programar: "si",
      mant_detalle: " Cambio de aceite ",
      mant_km: "6300",
      mant_fecha: "",
    }),
    { detalle: "Cambio de aceite", proximo_km: 6300, proxima_fecha: null },
  );
  assert.equal(siguienteMantenimiento.parse({ mant_detalle: "x" }), null);

  const { db, como, uno, cincoFotos, vehiculo } = await baseEvidencias();
  try {
    const v = await vehiculo("MAN101");
    await como("vendedor");
    const visita = (await uno<string>(
      "select public.ingresar_visita_evidencia($1)::text r",
      [
        {
          vehiculo_id: v,
          kilometraje: 1200,
          ...datosActa("ingreso"),
          fotos: await cincoFotos(v),
        },
      ],
    ))!;
    await db.exec("reset role");
    await db.query(
      `insert into public.ordenes_trabajo(visita_id,vehiculo_id,cliente_id,operador_id,descripcion,placa)
       select id,vehiculo_id,cliente_id,$2,'Cambio de ACEITE y alineación','MAN101' from public.visitas where id=$1`,
      [visita, idsEvidencia.admin],
    );
    await db.query("update public.visitas set estado='listo' where id=$1", [
      visita,
    ]);
    const hoy = (await uno<string>(
      "select ((now() at time zone 'America/Lima')::date)::text r",
    ))!;
    const propuesta = () =>
      uno<Record<string, unknown>>(
        "select public.propuesta_mantenimiento($1) r",
        [visita],
      );

    // Con el intervalo inicial (aceite cada 5 000 km).
    await como("vendedor");
    assert.deepEqual(await propuesta(), {
      detalle: "Cambio de aceite",
      intervalo_km: 5000,
      meses: null,
      proximo_km: 6200,
      proxima_fecha: null,
    });
    await como("caja");
    await assert.rejects(propuesta(), /Acceso denegado/);

    // Intervalos: solo el admin los define; la palabra clave se normaliza sin tildes.
    const guardar = (
      id: string | null,
      servicio: string,
      clave: string,
      km: number | null,
      meses: number | null,
      activo = true,
    ) =>
      uno<string>(
        "select public.guardar_intervalo_mantenimiento($1,$2,$3,$4,$5,$6)::text r",
        [id, servicio, clave, km, meses, activo],
      );
    await como("vendedor");
    await assert.rejects(
      guardar(null, "Alineación", "alineación", null, 6),
      /Acceso denegado/,
    );
    await como("admin");
    await assert.rejects(
      guardar(null, "Aceite", "aceite", 3000, null),
      /Ya hay un intervalo activo/,
    );
    await assert.rejects(
      guardar(null, "Alineación", "al", null, 6),
      /palabra clave/,
    );
    await assert.rejects(
      guardar(null, "Alineación", "alineacion", null, null),
      /kilómetros, en meses/,
    );
    await assert.rejects(
      guardar(null, "Alineación", "alineacion", 50, null),
      /entre 100 y 200 000/,
    );
    const alineacion = (await guardar(
      null,
      "Alineación",
      "Alineación",
      null,
      6,
    ))!;
    assert.equal(
      await uno<string>(
        "select palabra_clave r from public.intervalos_mantenimiento where id=$1",
        [alineacion],
      ),
      "alineacion",
    );
    await como("vendedor");
    const ambas = (await propuesta())!;
    assert.equal(ambas.detalle, "Alineación, Cambio de aceite");
    assert.equal(ambas.proximo_km, 6200);
    assert.equal(
      ambas.proxima_fecha,
      await uno<string>(
        "select (($1::date + interval '6 months')::date)::text r",
        [hoy],
      ),
    );
    await como("admin");
    await guardar(alineacion, "Alineación", "alineacion", null, 6, false);
    await como("vendedor");
    assert.equal((await propuesta())!.detalle, "Cambio de aceite");

    // Entrega con mantenimiento inválido: no se entrega nada.
    const entregar = (mantenimiento: unknown) =>
      uno("select public.entregar_visita_evidencia($1) r", [
        {
          id: visita,
          kilometraje: 1300,
          ...datosActa("salida"),
          fotos: [],
          mantenimiento,
        },
      ]);
    await assert.rejects(
      entregar({ detalle: "Cambio de aceite", proximo_km: 1250 }),
      /mayor al de salida \(1300 km\)/,
    );
    await assert.rejects(
      entregar({ detalle: "Cambio de aceite", proxima_fecha: hoy }),
      /posterior a hoy/,
    );
    await assert.rejects(
      entregar({ detalle: "Cambio de aceite" }),
      /kilometraje o la fecha/,
    );
    await assert.rejects(
      entregar({ detalle: "", proximo_km: 6300 }),
      /Describe/,
    );
    await assert.rejects(entregar("aceite"), /inválidos/);
    assert.equal(
      await uno<string>("select estado r from public.visitas where id=$1", [
        visita,
      ]),
      "listo",
    );

    // Entrega correcta: queda programado el siguiente mantenimiento de esta visita.
    await entregar({
      detalle: "Cambio de aceite",
      proximo_km: 6300,
      proxima_fecha: "",
    });
    const fila = (
      await db.query(
        `select v.estado,m.descripcion,m.proximo_km,m.proxima_fecha,m.estado programado
           from public.visitas v join public.mantenimientos m on m.visita_id=v.id where v.id=$1`,
        [visita],
      )
    ).rows;
    assert.deepEqual(fila, [
      {
        estado: "entregado",
        descripcion: "Cambio de aceite",
        proximo_km: 6300,
        proxima_fecha: null,
        programado: "programado",
      },
    ]);
    await como("admin");
    assert.ok(
      (await uno<number>(
        "select count(*)::int r from public.auditoria where tabla='intervalos_mantenimiento'",
      ))! >= 2,
    );
    await assert.rejects(
      db.query("update public.intervalos_mantenimiento set km=1"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

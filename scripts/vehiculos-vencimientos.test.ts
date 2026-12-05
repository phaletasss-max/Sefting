import assert from "node:assert/strict";
import { test } from "node:test";
import { baseEvidencias } from "./evidencias-fixture.ts";
import {
  textoVencimiento,
  vencimientosVehiculo,
} from "../src/lib/sistema/vencimientos.ts";

test("el tablero avisa del SOAT, la revisión técnica y los mantenimientos por vencer", async () => {
  assert.equal(textoVencimiento(5), "vence en 5 días");
  assert.equal(textoVencimiento(-3), "venció hace 3 días");
  assert.equal(textoVencimiento(null), "llegó al kilometraje");
  assert.ok(
    vencimientosVehiculo.safeParse({
      id: "00000000-0000-4000-8000-000000000001",
      soat_vence: "2027-01-10",
      revision_tecnica_vence: "",
    }).success,
  );
  assert.equal(
    vencimientosVehiculo.safeParse({
      id: "00000000-0000-4000-8000-000000000001",
      soat_vence: "10/01/2027",
      revision_tecnica_vence: "",
    }).success,
    false,
  );

  const { db, como, uno, vehiculo } = await baseEvidencias();
  try {
    const hoy = (await uno<string>(
      "select ((now() at time zone 'America/Lima')::date)::text r",
    ))!;
    const dia = (n: number) => {
      const d = new Date(hoy + "T12:00:00Z");
      d.setUTCDate(d.getUTCDate() + n);
      return d.toISOString().slice(0, 10);
    };
    const porVencer = await vehiculo("VEN101");
    const vencido = await vehiculo("VEN102");
    const lejano = await vehiculo("VEN103");
    const conMantenimiento = await vehiculo("VEN104");

    const guardar = (v: string, soat: string | null, rt: string | null) =>
      uno("select public.actualizar_vencimientos_vehiculo($1,$2,$3) r", [
        v,
        soat,
        rt,
      ]);
    await como("vendedor");
    await assert.rejects(
      guardar(porVencer, "1999-12-31", null),
      /SOAT no es válida/,
    );
    await assert.rejects(
      guardar(porVencer, null, dia(2000)),
      /revisión técnica no es válida/,
    );
    await guardar(porVencer, dia(10), dia(200));
    await guardar(vencido, dia(-3), dia(30));
    await guardar(lejano, dia(31), null);
    for (const rol of ["caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(guardar(lejano, null, null), /Acceso denegado/);
    }

    // Mantenimientos: uno por fecha dentro del plazo, uno por km ya alcanzado, uno lejano.
    await db.exec("reset role");
    for (const [detalle, km, fecha] of [
      ["Cambio de aceite", null, dia(7)],
      ["Rotación de llantas", 900, null],
      ["Cambio de faja", 90000, dia(120)],
    ] as const)
      await db.query(
        `insert into public.mantenimientos(vehiculo_id,cliente_id,operador_id,descripcion,proximo_km,proxima_fecha)
         select id,cliente_id,$2,$3,$4,$5 from public.vehiculos where id=$1`,
        [
          conMantenimiento,
          "00000000-0000-4000-8000-000000000901",
          detalle,
          km,
          fecha,
        ],
      );

    await como("caja");
    await assert.rejects(
      db.query("select * from public.alertas_vehiculos(0)"),
      /entre 1 y 90/,
    );
    const alertas = (
      await db.query<{
        placa: string;
        tipo: string;
        dias: number | null;
        detalle: string;
      }>("select placa,tipo,dias,detalle from public.alertas_vehiculos(30)")
    ).rows;
    assert.deepEqual(
      alertas.map((a) => [a.placa, a.tipo, a.dias]),
      [
        ["VEN104", "mantenimiento", null],
        ["VEN102", "soat", -3],
        ["VEN104", "mantenimiento", 7],
        ["VEN101", "soat", 10],
        ["VEN102", "revision_tecnica", 30],
      ],
    );
    assert.match(
      alertas[0].detalle,
      /Rotación de llantas · a los 900 km \(hoy 1,?000 km\)/,
    );
    await como("mecanico");
    await assert.rejects(
      db.query("select * from public.alertas_vehiculos(30)"),
      /Acceso denegado/,
    );
    await como("vendedor");
    await assert.rejects(
      db.query("update public.vehiculos set soat_vence=null where id=$1", [
        vencido,
      ]),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { baseEvidencias } from "./evidencias-fixture.ts";
import { fichaVehiculo } from "../src/lib/sistema/vehiculo-ficha.ts";

test("la ficha técnica del vehículo se edita con validación en la base", async () => {
  assert.ok(
    fichaVehiculo.safeParse({
      version: "XEI",
      motor: "1.8 L",
      combustible: "gasolina",
      transmision: "cvt",
      anio: "2021",
      color: "Gris",
      vin: "",
    }).success,
  );
  assert.equal(
    fichaVehiculo.safeParse({ combustible: "carbon", anio: "" }).success,
    false,
  );
  assert.equal(fichaVehiculo.safeParse({ anio: "1800" }).success, false);

  const { db, como, uno, vehiculo } = await baseEvidencias();
  try {
    const v = await vehiculo("FIC101");
    const editar = (p: object) =>
      uno("select public.actualizar_ficha_vehiculo($1,$2) r", [v, p]);
    await como("vendedor");
    await assert.rejects(
      editar({ combustible: "carbon" }),
      /Combustible inválido/,
    );
    await assert.rejects(
      editar({ transmision: "manual" }),
      /Transmisión inválida/,
    );
    await assert.rejects(editar({ anio: "20x1" }), /Año inválido/);
    await assert.rejects(editar({ motor: "x".repeat(61) }), /hasta 60/);
    await editar({
      version: " XEI ",
      motor: "1.8 L 2ZR",
      combustible: "hibrido",
      transmision: "cvt",
      anio: "2021",
      color: "Gris",
      vin: "jtd123",
    });
    assert.deepEqual(
      (
        await db.query(
          "select version,motor,combustible,transmision,anio,color,vin from public.vehiculos where id=$1",
          [v],
        )
      ).rows[0],
      {
        version: "XEI",
        motor: "1.8 L 2ZR",
        combustible: "hibrido",
        transmision: "cvt",
        anio: 2021,
        color: "Gris",
        vin: "JTD123",
      },
    );
    await como("caja");
    await assert.rejects(editar({}), /Acceso denegado/);
    await como("mecanico");
    await assert.rejects(editar({}), /Acceso denegado/);
    await assert.rejects(
      db.query("update public.vehiculos set motor='x' where id=$1", [v]),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

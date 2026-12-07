import assert from "node:assert/strict";
import { test } from "node:test";
import { prepararTaller } from "./taller-fixture.ts";
import {
  armarMensaje,
  enlaceWhatsapp,
  formularioPlantilla,
  variablesInvalidas,
} from "../src/lib/sistema/plantillas.ts";

test("PT-26.1: armado de mensajes con variables y enlace wa.me", () => {
  assert.equal(
    armarMensaje("Hola {cliente}, su {placa} cuesta {total}. Ver: {enlace}", {
      cliente: "Cliente ficticio",
      placa: "ABC123",
      total: "S/ 118.00",
      enlace: "https://x.example/o/abc",
    }),
    "Hola Cliente ficticio, su ABC123 cuesta S/ 118.00. Ver: https://x.example/o/abc",
  );
  assert.equal(
    armarMensaje("Su vehículo {placa} está listo. Detalle: {enlace}", {
      placa: "ABC123",
    }),
    "Su vehículo ABC123 está listo. Detalle.",
  );
  assert.deepEqual(variablesInvalidas("Hola {cliente} {nombre} {}"), [
    "nombre",
    "",
  ]);
  assert.equal(
    formularioPlantilla.safeParse({
      clave: "avance",
      cuerpo: "Hola {client}, avance",
    }).success,
    false,
  );
  assert.equal(
    formularioPlantilla.safeParse({
      clave: "otra",
      cuerpo: "Hola {cliente}, avance",
    }).success,
    false,
  );
  assert.equal(
    enlaceWhatsapp("51987654321", "Hola & adiós"),
    "https://wa.me/51987654321?text=Hola%20%26%20adi%C3%B3s",
  );
  assert.equal(enlaceWhatsapp("987654321", "x"), null);
  assert.equal(enlaceWhatsapp(null, "x"), null);
});

test("PT-26.1: cinco plantillas editables solo por admin, con variables validadas", async () => {
  const { db, como, uno, filas } = await prepararTaller();
  try {
    await como("vendedor");
    const lista = await filas<{ clave: string }>(
      "select clave from public.plantillas_mensaje order by orden",
    );
    assert.deepEqual(
      lista.map((p) => p.clave),
      [
        "vehiculo_recibido",
        "cotizacion_lista",
        "avance",
        "listo_recoger",
        "recordatorio_mantenimiento",
      ],
    );
    await assert.rejects(
      db.query(
        "select public.guardar_plantilla_mensaje('avance','Hola {cliente}, nuevo texto')",
      ),
      /Acceso denegado/,
    );
    await assert.rejects(
      db.query("update public.plantillas_mensaje set cuerpo='x'"),
      /permission denied/,
    );
    await como("mecanico");
    assert.equal(
      await uno("select count(*)::int r from public.plantillas_mensaje"),
      0,
    );

    await como("admin");
    await db.query(
      "select public.guardar_plantilla_mensaje('avance','  Hola {cliente}, su {placa} avanza: {enlace}  ')",
    );
    assert.equal(
      await uno(
        "select cuerpo r from public.plantillas_mensaje where clave='avance'",
      ),
      "Hola {cliente}, su {placa} avanza: {enlace}",
    );
    await assert.rejects(
      db.query(
        "select public.guardar_plantilla_mensaje('avance','Hola {nombre}, su vehículo')",
      ),
      /La variable \{nombre\} no existe/,
    );
    await assert.rejects(
      db.query("select public.guardar_plantilla_mensaje('avance','corto')"),
      /de 10 a 1000/,
    );
    await assert.rejects(
      db.query(
        "select public.guardar_plantilla_mensaje('otra','Hola {cliente}, texto')",
      ),
      /Plantilla no encontrada/,
    );
    await db.exec("reset role");
    assert.ok(
      (await uno<number>(
        "select count(*)::int r from public.auditoria where tabla='plantillas_mensaje'",
      ))! >= 1,
    );
  } finally {
    await db.close();
  }
});

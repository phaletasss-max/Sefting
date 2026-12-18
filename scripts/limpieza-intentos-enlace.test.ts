import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex } from "./kardex-fixture.ts";

// PT-24.2: los contadores vencidos se limpian; los de la última hora siguen limitando.
test("limpieza de intentos: solo servidor y solo contadores de más de una hora", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    await superusuario();
    await db.exec(`insert into privado.intentos_enlace_cliente(ip,ventana,intentos) values
      ('203.0.113.1', date_trunc('minute', now()) - interval '2 hours', 20),
      ('203.0.113.2', date_trunc('minute', now()) - interval '1 day', 5),
      ('203.0.113.3', date_trunc('minute', now()), 3)`);
    for (const rol of ["admin", "caja", "vendedor", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        db.query("select public.limpiar_intentos_enlace_servicio()"),
        /permission denied/,
      );
    }
    await superusuario();
    await db.exec("set role service_role");
    const r = await db.query<{ n: number }>(
      "select public.limpiar_intentos_enlace_servicio() n",
    );
    assert.equal(r.rows[0].n, 2);
    await db.exec("reset role");
    const quedan = await db.query<{ ip: string }>(
      "select host(ip) ip from privado.intentos_enlace_cliente",
    );
    assert.deepEqual(
      quedan.rows.map((f) => f.ip),
      ["203.0.113.3"],
    );
  } finally {
    await db.close();
  }
});

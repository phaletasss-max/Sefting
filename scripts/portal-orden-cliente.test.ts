import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, randomBytes } from "node:crypto";
import { prepararTaller } from "./taller-fixture.ts";
import { ordenPublica } from "../src/lib/sistema/enlace-cliente.ts";

const hash = () => createHash("sha256").update(randomBytes(32)).digest("hex");

test("PT-25.1: el portal muestra solo la orden del enlace vigente, sin datos internos", async () => {
  const { db, como, uno, ingresar, orden } = await prepararTaller();
  const server = async () => {
    await db.exec(
      "reset role; select set_config('request.jwt.claim.sub','',false); set role service_role",
    );
  };
  const ver = (h: string, ip = "192.0.2.10") =>
    uno<Record<string, unknown> | null>(
      "select public.ver_orden_publica($1,$2::inet) r",
      [h, ip],
    );
  const emitir = (ot: string, h: string) =>
    db.query("select public.emitir_enlace_portal_erp($1,$2)", [ot, h]);
  try {
    const va = await ingresar(),
      vb = await ingresar();
    const a = (await orden(va))!,
      b = (await orden(vb))!;
    const h1 = hash(),
      h2 = hash(),
      h3 = hash();
    await db.exec("reset role");
    const placaA = await uno<string>(
      "select placa r from public.ordenes_trabajo where id=$1",
      [a],
    );
    const placaB = await uno<string>(
      "select placa r from public.ordenes_trabajo where id=$1",
      [b],
    );

    for (const rol of ["mecanico", "caja"] as const) {
      await como(rol);
      await assert.rejects(emitir(a, h1), /Acceso denegado/);
    }
    await como("vendedor");
    await assert.rejects(emitir(a, "no-es-hash"), /Enlace inválido/);
    await emitir(a, h1);
    await emitir(b, h3);
    await assert.rejects(ver(h1), /permission denied/);

    await server();
    const d = await ver(h1);
    assert.equal(d?.placa, placaA);
    assert.ok(ordenPublica.safeParse(d).success, JSON.stringify(d));
    const texto = JSON.stringify(d);
    for (const prohibido of [
      a,
      b,
      va,
      h1,
      placaB!,
      "Perfil",
      "costo",
      "operador",
    ])
      assert.ok(!texto.includes(prohibido), "expone " + prohibido);
    assert.equal((await ver(h3))?.placa, placaB);
    assert.equal(await ver(hash()), null);
    assert.equal(await ver("x"), null);

    await como("admin");
    await emitir(a, h2);
    await server();
    assert.equal(await ver(h1), null, "el enlace anterior queda revocado");
    assert.equal((await ver(h2))?.placa, placaA);

    await db.exec(
      `reset role; update privado.enlaces_portal set emitido=now()-interval '100 days', vence=now()-interval '1 day' where huella='${h3}'`,
    );
    await server();
    assert.equal(await ver(h3), null, "vencido");

    await db.exec("reset role; set role anon");
    await assert.rejects(ver(h2), /permission denied/);
    await db.exec("reset role");
    assert.equal(
      await uno(
        "select count(*)::int r from public.ot_eventos where orden_id=$1 and detalle like 'Enlace del portal%'",
        [a],
      ),
      2,
    );

    // PT-25.3 · estado para el panel, revocación inmediata y vencimiento a 30 días de la entrega.
    const estado = (ot: string) =>
      uno<{ vigente: boolean } | null>(
        "select public.enlace_portal_erp($1) r",
        [ot],
      );
    await como("mecanico");
    await assert.rejects(estado(a), /Acceso denegado/);
    await assert.rejects(
      db.query("select public.revocar_enlace_portal_erp($1)", [a]),
      /Acceso denegado/,
    );
    await como("vendedor");
    assert.equal((await estado(a))?.vigente, true);
    assert.equal((await estado(b))?.vigente, false);
    await db.query("select public.revocar_enlace_portal_erp($1)", [a]);
    assert.equal(await estado(a), null);
    await server();
    assert.equal(await ver(h2), null, "revocado deja de funcionar al instante");
    await db.exec("reset role");
    assert.equal(
      await uno(
        "select count(*)::int r from public.ot_eventos where orden_id=$1 and detalle like 'Enlace del portal%revocado'",
        [a],
      ),
      1,
    );
    const vence = (emitido: string, vence: string, salida: string | null) =>
      uno<string>(
        "select (privado.vence_enlace_portal(row(gen_random_uuid(),gen_random_uuid(),repeat('a',64),gen_random_uuid(),$1::timestamptz,$2::timestamptz,null,null)::privado.enlaces_portal,$3::timestamptz) at time zone 'UTC')::text r",
        [emitido, vence, salida],
      );
    assert.equal(
      await vence("2026-01-01Z", "2026-04-01Z", null),
      "2026-04-01 00:00:00",
    );
    assert.equal(
      await vence("2026-01-01Z", "2026-04-01Z", "2026-01-10Z"),
      "2026-02-09 00:00:00",
    );
    assert.equal(
      await vence("2026-01-01Z", "2026-04-01Z", "2026-03-20Z"),
      "2026-04-01 00:00:00",
    );
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { accionDenegada } from "../src/lib/sistema/permisos.ts";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";

const anular =
  "select public.anular_compra_erp('00000000-0000-4000-8000-0000000000ff','motivo')";

test("PT-12.3: un intento de anulación sin permiso queda en la auditoría aunque la transacción se deshaga", async () => {
  const { db, usar } = await baseErp();
  const auditados = async () =>
    (
      await db.query<{ actor_id: string; despues: Record<string, string> }>(
        "select actor_id, despues from public.auditoria where operacion = 'DENEGADO' order by fecha",
      )
    ).rows;
  try {
    await usar("vendedor");
    // La función falla con el error de siempre y su transacción se deshace entera.
    await db.exec("begin");
    const error = await db.query(anular).then(
      () => null,
      (e: { message: string; code?: string; hint?: string }) => e,
    );
    await db.exec("rollback");
    assert.equal(error?.message, "Acceso denegado");
    assert.equal(error?.code, "42501");
    assert.equal(accionDenegada(error), "compra.anular");
    // La app lo registra después, en otra transacción.
    const { rows } = await db.query<{ ok: boolean }>(
      "select public.registrar_acceso_denegado($1) as ok",
      [accionDenegada(error)],
    );
    assert.equal(rows[0].ok, true);
    // Un reintento inmediato no duplica la fila.
    const { rows: otra } = await db.query<{ ok: boolean }>(
      "select public.registrar_acceso_denegado('compra.anular') as ok",
    );
    assert.equal(otra[0].ok, false);
    // Solo se registra lo que de verdad se negó.
    await usar("admin");
    const { rows: admin } = await db.query<{ ok: boolean }>(
      "select public.registrar_acceso_denegado('compra.anular') as ok",
    );
    assert.equal(admin[0].ok, false);
    // Las acciones que todavía usan el rol fijo no se registran por esta vía.
    await usar("mecanico");
    const { rows: fija } = await db.query<{ ok: boolean }>(
      "select public.registrar_acceso_denegado('venta.anular') as ok",
    );
    assert.equal(fija[0].ok, false);
    await assert.rejects(
      db.query("select public.registrar_acceso_denegado('no.existe')"),
      /La acción indicada no existe/,
    );
    // Nadie escribe la auditoría directamente.
    await assert.rejects(
      db.query(
        "insert into public.auditoria (tabla, registro_id, operacion) values ('x', gen_random_uuid(), 'DENEGADO')",
      ),
      /permission denied/,
    );
    // Sin sesión no se registra nada.
    await db.exec("reset role; set role anon");
    await assert.rejects(
      db.query("select public.registrar_acceso_denegado('compra.anular')"),
      /permission denied/,
    );

    // El admin lo ve en la auditoría: quién, qué acción y con qué rol.
    await usar("admin");
    const filas = await auditados();
    assert.equal(filas.length, 1);
    assert.equal(filas[0].actor_id, usuariosPrueba.vendedor);
    assert.equal(filas[0].despues.accion, "compra.anular");
    assert.equal(filas[0].despues.rol, "vendedor");
    await usar("vendedor");
    assert.deepEqual(await auditados(), []);
  } finally {
    await db.close();
  }
});

test("accionDenegada reconoce solo los errores de la matriz", () => {
  assert.equal(
    accionDenegada({ code: "42501", hint: "permiso:stock.ajustar" }),
    "stock.ajustar",
  );
  assert.equal(accionDenegada({ code: "42501", hint: null }), null);
  assert.equal(
    accionDenegada({ code: "22023", hint: "permiso:stock.ajustar" }),
    null,
  );
  assert.equal(
    accionDenegada({ code: "42501", hint: "permiso:x'; drop" }),
    null,
  );
  assert.equal(accionDenegada(null), null);
});

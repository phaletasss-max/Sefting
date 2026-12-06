import assert from "node:assert/strict";
import { test } from "node:test";
import { matrizPermisos } from "../src/lib/sistema/permisos.ts";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";

const anular =
  "select public.anular_compra_erp('00000000-0000-4000-8000-0000000000ff','motivo')";
const guardar = "select public.guardar_permisos_accion($1, $2, $3) as n";

test("PT-12.2: solo el admin con 2FA cambia la matriz, con motivo e historial, y rige de inmediato", async () => {
  const { db, usar } = await baseErp();
  try {
    // Dar el permiso a vendedor.
    await usar("admin");
    const { rows } = await db.query<{ n: number }>(guardar, [
      "compra.anular",
      ["admin", "vendedor"],
      "El vendedor anula órdenes mal cargadas",
    ]);
    assert.equal(rows[0].n, 1);
    await usar("vendedor");
    await assert.rejects(db.query(anular), /Orden no encontrada/);

    // Quitarlo se refleja en la siguiente llamada.
    await usar("admin");
    const { rows: quitar } = await db.query<{ n: number }>(guardar, [
      "compra.anular",
      ["admin"],
      "Vuelve a ser solo del administrador",
    ]);
    assert.equal(quitar[0].n, 1);
    // Guardar lo mismo no cambia nada.
    const { rows: igual } = await db.query<{ n: number }>(guardar, [
      "compra.anular",
      ["admin"],
      "Sin cambios",
    ]);
    assert.equal(igual[0].n, 0);
    await usar("vendedor");
    await assert.rejects(db.query(anular), /Acceso denegado/);

    // Reglas fijas.
    await usar("admin");
    for (const [accion, roles, motivo, error] of [
      ["permisos.gestionar", [], "Me quito el acceso", /Solo el administrador/],
      [
        "permisos.gestionar",
        ["admin", "caja"],
        "Caja también",
        /Solo el administrador/,
      ],
      ["venta.anular", ["admin", "caja"], "Todavía rol fijo", /rol fijo/],
      [
        "compra.anular",
        ["admin", "gerente"],
        "Rol inexistente",
        /roles no existe/,
      ],
      ["compra.anular", ["admin"], "x", /motivo/],
      ["no.existe", ["admin"], "Acción inexistente", /no existe/],
    ] as const)
      await assert.rejects(
        db.query(guardar, [accion, roles, motivo]),
        error,
        accion,
      );

    // Historial con quién, antes, después y motivo; y rastro en la auditoría.
    const matriz = matrizPermisos.parse(
      (await db.query<{ m: unknown }>("select public.permisos_erp() as m"))
        .rows[0].m,
    );
    assert.ok(matriz.roles.length >= 4);
    assert.ok(matriz.acciones.length >= 20);
    assert.deepEqual(
      matriz.historial.map((h) => [h.rol, h.accion, h.antes, h.despues]),
      [
        ["vendedor", "compra.anular", true, false],
        ["vendedor", "compra.anular", false, true],
      ],
    );
    assert.equal(matriz.historial[0].usuario, "Usuario de prueba");
    const { rows: auditoria } = await db.query<{ n: number }>(
      "select count(*)::int as n from public.auditoria where tabla = 'permisos_rol' and operacion = 'UPDATE' and actor_id = $1",
      [usuariosPrueba.admin],
    );
    assert.equal(auditoria[0].n, 2);
    const { rows: historial } = await db.query<{ cambiado_por: string }>(
      "select distinct cambiado_por from public.permisos_historial",
    );
    assert.deepEqual(historial, [{ cambiado_por: usuariosPrueba.admin }]);

    // Nadie más lee ni cambia la matriz por esta vía.
    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        db.query(guardar, ["compra.anular", ["admin", rol], "Me lo doy"]),
        /Acceso denegado/,
      );
      await assert.rejects(
        db.query("select public.permisos_erp()"),
        /Acceso denegado/,
      );
      assert.deepEqual(
        (await db.query("select * from public.permisos_historial")).rows,
        [],
      );
    }
    // El admin sin 2FA tampoco.
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [usuariosPrueba.admin, JSON.stringify({ aal: "aal1" })],
    );
    await assert.rejects(
      db.query(guardar, ["compra.anular", ["admin"], "Sin 2FA"]),
      /Acceso denegado/,
    );
    // El historial no se toca.
    await usar("admin");
    await assert.rejects(
      db.query("delete from public.permisos_historial"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

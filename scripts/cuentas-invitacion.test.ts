import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import { faltaCodigo } from "../src/lib/sistema/verificacion.ts";
import {
  codigoInvitacion,
  huellaInvitacion,
  leerCodigoInvitacion,
} from "../src/lib/sistema/invitaciones.ts";
import { surfaceRoute } from "../src/lib/sistema/surface.ts";

const nuevo = (n: number) => `00000000-0000-4000-8000-0000000117a${n}`;

test("PT-11.7: el código de invitación se acepta solo o dentro de su enlace", () => {
  const codigo = codigoInvitacion();
  assert.match(codigo, /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(codigo, codigoInvitacion());
  assert.equal(leerCodigoInvitacion(` ${codigo} `), codigo);
  assert.equal(
    leerCodigoInvitacion(`https://sefting.vercel.app/${codigo}`),
    codigo,
  );
  for (const malo of ["", "abc", codigo + "x", "https://sefting.vercel.app/"])
    assert.equal(leerCodigoInvitacion(malo), null);
  assert.match(huellaInvitacion(codigo), /^[0-9a-f]{64}$/);
  assert.equal(surfaceRoute("admin", "/" + codigo), "registro");
  assert.equal(surfaceRoute("admin", "/" + codigo + "x"), "not-found");
  assert.equal(surfaceRoute("landing", "/" + codigo), "pass");
});

test("PT-11.7: Google Authenticator obligatorio según la cuenta; siempre para administradores", () => {
  assert.equal(faltaCodigo("caja", "aal1", "aal1", true), true);
  assert.equal(faltaCodigo("caja", "aal2", "aal2", true), false);
  assert.equal(faltaCodigo("caja", "aal1", "aal1", false), false);
  assert.equal(faltaCodigo("admin", "aal1", "aal1", false), true);
});

test("PT-11.7: solo el principal invita; el enlace sirve una vez y fija el rol", async () => {
  const { db, usar } = await baseErp();
  const uno = async (sql: string, p: unknown[] = []) =>
    Object.values((await db.query<Record<string, unknown>>(sql, p)).rows[0])[0];
  const invitar = (huella: string, rol = "caja", correo = "", exige = false) =>
    uno(
      "select public.crear_invitacion_cuenta_erp($1,$2,null,5,$3,$4,'Prueba',72)",
      [huella, rol, exige, correo],
    );
  const servicio = () => db.exec("reset role; set role service_role");
  const usarla = (
    huella: string,
    usuario: string,
    correo = "ana@example.com",
  ) =>
    uno(
      "select public.usar_invitacion_cuenta_servicio($1,$2,$3,'Ana','Prueba','999 000 111')",
      [huella, usuario, correo],
    );
  const entrar = async (id: string, aal: string) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [id, JSON.stringify({ aal })],
    );
    return uno("select privado.rol_sistema()");
  };
  const h = (n: number) => String(n).repeat(64);
  try {
    for (const n of [1, 2, 3, 4])
      await db.query("insert into auth.users (id) values ($1)", [nuevo(n)]);
    // El primer administrador es el principal; el segundo no.
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Segundo admin','admin',false)",
      [nuevo(4)],
    );
    assert.deepEqual(
      (await db.query("select id from public.perfiles where es_raiz")).rows,
      [{ id: usuariosPrueba.admin }],
    );
    assert.equal(await entrar(nuevo(4), "aal2"), "admin");
    await assert.rejects(invitar(h(1)), /administrador principal/);
    await assert.rejects(
      uno("select public.cuentas_sistema_erp()"),
      /principal/,
    );
    await assert.rejects(
      uno(
        "select public.registrar_accion_cuenta_erp($1,'contrasena_temporal')",
        [usuariosPrueba.caja],
      ),
      /principal/,
    );
    const cambiado = await db.query(
      "update public.perfiles set rol='admin' where id=$1 returning id",
      [usuariosPrueba.caja],
    );
    assert.equal(cambiado.rows.length, 0);
    for (const rol of ["caja", "vendedor", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(invitar(h(1)), /principal/);
    }

    await usar("admin");
    await assert.rejects(invitar(h(1), "dueño"), /rol/);
    await assert.rejects(invitar(h(1), "caja", "no-es-correo"), /correo/);
    const primera = await invitar(h(1), "caja", "ANA@example.com");
    await invitar(h(2), "admin");
    const tercera = await invitar(h(3));
    // Para administradores el código es obligatorio aunque no se marque.
    assert.equal(
      await uno(
        "select exige_2fa from public.invitaciones_cuenta_erp where rol='admin'",
      ),
      true,
    );
    await assert.rejects(
      db.query("select huella from public.invitaciones_cuenta_erp"),
      /permission denied/,
    );
    await assert.rejects(usarla(h(1), nuevo(1)), /permission denied/);
    await uno("select public.revocar_invitacion_cuenta_erp($1)", [tercera]);

    await servicio();
    const consulta = (huella: string) =>
      uno("select public.consultar_invitacion_cuenta_servicio($1)", [huella]);
    assert.equal(((await consulta(h(1))) as { rol: string }).rol, "caja");
    assert.equal(await consulta(h(3)), null);
    assert.equal(await consulta(h(9)), null);
    await assert.rejects(usarla(h(3), nuevo(1)), /anulado/);
    await assert.rejects(
      usarla(h(1), nuevo(1), "otra@example.com"),
      /otro correo/,
    );
    assert.equal(await usarla(h(1), nuevo(1)), true);
    await assert.rejects(usarla(h(1), nuevo(2)), /ya se usó/);
    await db.exec("reset role");
    await db.query(
      "update public.invitaciones_cuenta_erp set vence=now()-interval '1 minute' where rol='admin'",
    );
    await servicio();
    assert.equal(await consulta(h(2)), null);
    await assert.rejects(usarla(h(2), nuevo(2)), /venció/);

    await usar("admin");
    await assert.rejects(
      uno("select public.revocar_invitacion_cuenta_erp($1)", [primera]),
      /ya se usó/,
    );
    const cuentas = (await uno("select public.cuentas_sistema_erp()")) as {
      id: string;
      nombre: string;
      rol: string;
      telefono: string;
    }[];
    assert.equal(cuentas[0].id, usuariosPrueba.admin);
    const ana = cuentas.find((c) => c.id === nuevo(1));
    assert.deepEqual(
      [ana?.nombre, ana?.rol, ana?.telefono],
      ["Ana Prueba", "caja", "999 000 111"],
    );

    // La cuenta nueva entra sin código hasta que el principal lo exige.
    assert.equal(await entrar(nuevo(1), "aal1"), "caja");
    await usar("admin");
    await db.query("update public.perfiles set exige_2fa=true where id=$1", [
      nuevo(1),
    ]);
    assert.equal(await entrar(nuevo(1), "aal1"), null);
    assert.equal(await entrar(nuevo(1), "aal2"), "caja");

    // Nadie puede dejar al sistema sin administrador principal.
    await db.exec("reset role");
    await assert.rejects(
      db.query("update public.perfiles set activo=false where es_raiz"),
      /cuenta principal/,
    );
    assert.equal(
      await uno(
        "select count(*)::int from public.auditoria where antes ? 'huella' or despues ? 'huella'",
      ),
      0,
    );
  } finally {
    await db.close();
  }
});

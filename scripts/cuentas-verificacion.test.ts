import assert from "node:assert/strict";
import { test } from "node:test";
import { prepararTaller } from "./taller-fixture.ts";
import { contrasenaTemporal } from "../src/lib/sistema/cuentas.ts";
import { faltaCodigo } from "../src/lib/sistema/verificacion.ts";
import { rutaPermitidaAlmacen } from "../src/lib/sistema/menu.ts";
import { passwordSchema } from "../src/lib/sistema/schema.ts";

test("PT-11.5: la contraseña temporal se dicta sin confusiones y cumple la política", () => {
  const vistas = new Set<string>();
  for (let i = 0; i < 300; i++) {
    const clave = contrasenaTemporal();
    assert.match(clave, /^[A-Za-z2-9]{4}(-[A-Za-z2-9]{4}){3}$/);
    assert.doesNotMatch(clave, /[lIoO01]/);
    assert.match(clave, /[a-z]/);
    assert.match(clave, /[A-Z]/);
    assert.match(clave, /[2-9]/);
    assert.ok(passwordSchema.safeParse(clave).success);
    vistas.add(clave);
  }
  assert.equal(vistas.size, 300);
});

test("PT-11.5: el código se pide al administrador y a quien activó la verificación", () => {
  assert.equal(faltaCodigo("admin", "aal1", "aal1"), true);
  assert.equal(faltaCodigo("admin", "aal1", "aal2"), true);
  assert.equal(faltaCodigo("admin", "aal2", "aal2"), false);
  assert.equal(faltaCodigo("vendedor", "aal1", "aal1"), false);
  assert.equal(faltaCodigo("vendedor", "aal1", "aal2"), true);
  assert.equal(faltaCodigo("mecanico", "aal2", "aal2"), false);
  assert.equal(faltaCodigo("caja", undefined, undefined), false);
  // «Mi cuenta» también es para el rol almacén.
  assert.equal(rutaPermitidaAlmacen("/sistema/cuenta"), true);
});

test("PT-11.5: solo el administrador da contraseñas temporales y quita la verificación de otros, con auditoría", async () => {
  const { db, ids, como, uno, filas } = await prepararTaller();
  try {
    const accion = (usuario: string, tipo: string) =>
      db.query("select public.registrar_accion_cuenta_erp($1,$2)", [
        usuario,
        tipo,
      ]);
    await como("vendedor");
    await assert.rejects(accion(ids.caja, "contrasena_temporal"), {
      code: "42501",
    });
    await como("admin");
    await assert.rejects(accion(ids.admin, "contrasena_temporal"), {
      code: "22023",
      message: /Mi cuenta/,
    });
    await assert.rejects(accion(ids.caja, "borrar"), { code: "22023" });
    await assert.rejects(
      accion("00000000-0000-4000-8000-0000000029ff", "contrasena_temporal"),
      /no encontrado/,
    );
    await accion(ids.caja, "contrasena_temporal");
    await accion(ids.mecanico, "doble_factor_quitado");

    await db.exec("reset role");
    assert.deepEqual(
      await filas(
        "select nombre, debe_cambiar_password from public.perfiles where id = any($1) order by nombre",
        [[ids.caja, ids.mecanico]],
      ),
      [
        { nombre: "Perfil caja", debe_cambiar_password: true },
        { nombre: "Perfil mecanico", debe_cambiar_password: false },
      ],
    );
    assert.deepEqual(
      await filas(
        "select actor_id::text as actor, despues->>'descripcion' as descripcion from public.auditoria where operacion='CUENTA' order by despues->>'accion'",
      ),
      [
        {
          actor: ids.admin,
          descripcion: "Contraseña temporal para Perfil caja",
        },
        {
          actor: ids.admin,
          descripcion: "Verificación en dos pasos quitada a Perfil mecanico",
        },
      ],
    );

    // Con la contraseña temporal, caja no opera hasta elegir la suya.
    const rolDe = async (usuario: string, aal: string) => {
      await db.exec("reset role");
      await db.query(
        "select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claims',$2,false)",
        [usuario, JSON.stringify({ aal })],
      );
      return uno<string | null>("select privado.rol_sistema() as r");
    };
    assert.equal(await rolDe(ids.caja, "aal1"), null);
    await db.query(
      "update auth.users set encrypted_password='nueva' where id=$1",
      [ids.caja],
    );
    assert.equal(await rolDe(ids.caja, "aal1"), "caja");
  } finally {
    await db.close();
  }
});

test("PT-11.5: quien activó la verificación en dos pasos necesita el código también en la base", async () => {
  const { db, ids, uno } = await prepararTaller();
  try {
    const rolDe = async (usuario: string, aal: string) => {
      await db.exec("reset role");
      await db.query(
        "select set_config('request.jwt.claim.sub',$1,false), set_config('request.jwt.claims',$2,false)",
        [usuario, JSON.stringify({ aal })],
      );
      return uno<string | null>("select privado.rol_sistema() as r");
    };
    // Sin verificación: igual que antes.
    assert.equal(await rolDe(ids.vendedor, "aal1"), "vendedor");
    assert.equal(await rolDe(ids.admin, "aal1"), null);
    assert.equal(await rolDe(ids.admin, "aal2"), "admin");

    // Un factor sin verificar no cambia nada; uno verificado exige el código.
    await db.exec("reset role");
    await db.query(
      "insert into auth.mfa_factors (user_id, status) values ($1,'unverified')",
      [ids.vendedor],
    );
    assert.equal(await rolDe(ids.vendedor, "aal1"), "vendedor");
    await db.exec("reset role");
    await db.query(
      "insert into auth.mfa_factors (user_id, status) values ($1,'verified')",
      [ids.vendedor],
    );
    assert.equal(await rolDe(ids.vendedor, "aal1"), null);
    assert.equal(await rolDe(ids.vendedor, "aal2"), "vendedor");

    // Al quitarle la verificación, vuelve a entrar solo con su contraseña.
    await db.exec("reset role");
    await db.query("delete from auth.mfa_factors where user_id=$1", [
      ids.vendedor,
    ]);
    assert.equal(await rolDe(ids.vendedor, "aal1"), "vendedor");
  } finally {
    await db.close();
  }
});

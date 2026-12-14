import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import sharp from "sharp";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import {
  datosEmpresaErp,
  formularioEmpresa,
  normalizarLogo,
  rucValido,
} from "../src/lib/sistema/empresa-datos.ts";
import {
  leerLogoConfigurado,
  olvidarLogoConfigurado,
  prepararLogo,
} from "../src/lib/sistema/documentos-venta/logo.ts";

const ids = {
  admin: "00000000-0000-4000-8000-000000005001",
  vendedor: "00000000-0000-4000-8000-000000005002",
  caja: "00000000-0000-4000-8000-000000005003",
  mecanico: "00000000-0000-4000-8000-000000005004",
};

// Datos ficticios: el RUC cumple el dígito verificador pero no es de una empresa real.
const empresa = {
  nombre: "Taller de Prueba S.A.C.",
  nombre_comercial: "Taller Prueba",
  ruc: "20600000005",
  direccion: "Av. Ficticia 123",
  ciudad: "Huancayo",
  telefono: "064 000000",
  telefono_secundario: "",
  whatsapp: "51900000000",
  email: "contacto@ejemplo.pe",
  rubro: "Mecánica automotriz",
  eslogan: "Servicio de prueba",
  cuentas_bancarias: "Banco Ficticio · Soles · 000-0000000-0-00",
};

test("la empresa y su logo se editan solo como admin y llegan a los PDF", async () => {
  const db = await PGlite.create();
  const como = async (rol: keyof typeof ids) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [ids[rol], JSON.stringify({ aal: "aal2" })],
    );
  };
  const uno = async <T>(sql: string, valores: unknown[] = []) =>
    (await db.query<{ r: T }>(sql, valores)).rows[0]?.r;

  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const archivo of (await readdir("supabase/migrations"))
      .filter((x) => x.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    for (const [rol, id] of Object.entries(ids)) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
        [id, `Perfil ${rol}`, rol],
      );
    }

    // Validación del formulario (la base vuelve a validar).
    assert.ok(rucValido("20600000005"));
    assert.ok(!rucValido("20600000006"));
    assert.ok(!rucValido("30600000005"));
    assert.equal(formularioEmpresa.safeParse(empresa).success, true);
    const malo = formularioEmpresa.safeParse({
      ...empresa,
      ruc: "20600000006",
    });
    assert.equal(
      malo.success ? "" : malo.error.issues[0].message,
      "El RUC no es válido: revisa los 11 dígitos.",
    );

    // Sin la fila de empresa, empresa_erp devuelve null y el admin la crea.
    await como("admin");
    assert.equal(await uno("select public.empresa_erp() as r"), null);
    const creada = datosEmpresaErp.parse(
      await uno("select public.actualizar_empresa_erp($1) as r", [empresa]),
    );
    assert.equal(creada?.ruc, "20600000005");
    assert.equal(creada?.telefono_secundario, null);
    assert.equal(creada?.logo, null);

    // La web pública y los PDF (getCompany) leen los mismos datos.
    await db.exec("reset role; set role anon");
    assert.equal(
      await uno("select nombre as r from public.empresa_publica"),
      "Taller de Prueba S.A.C.",
    );
    assert.equal(
      await uno("select nombre as r from public.empresa"),
      "Taller de Prueba S.A.C.",
    );
    await assert.rejects(
      db.query("select cuentas_bancarias from public.empresa"),
      /permission denied/,
      "la vista pública no debe habilitar columnas internas de empresa",
    );

    // Validaciones en la base.
    await como("admin");
    const guardar = (cambios: object) =>
      uno("select public.actualizar_empresa_erp($1) as r", [
        { ...empresa, ...cambios },
      ]);
    await assert.rejects(guardar({ ruc: "20600000006" }), /RUC no es válido/);
    await assert.rejects(guardar({ whatsapp: "987654321" }), /WhatsApp/);
    await assert.rejects(guardar({ email: "sin-arroba" }), /correo válido/);
    await assert.rejects(guardar({ nombre: "  " }), /razón social/);
    await assert.rejects(guardar({ telefono: "abc" }), /teléfono/);
    await assert.rejects(guardar({ nombre: 12 }), /razón social/);
    await assert.rejects(
      guardar({ cuentas_bancarias: "x".repeat(601) }),
      /cuentas bancarias/,
    );
    await assert.rejects(
      uno("select public.actualizar_empresa_erp($1) as r", ['"texto"']),
      /Datos de la empresa inválidos/,
    );

    // Edición: limpia espacios y deja auditoría con antes y después.
    const editada = datosEmpresaErp.parse(
      await guardar({
        nombre: "  Taller   de Prueba  E.I.R.L. ",
        telefono_secundario: "964 000 000",
      }),
    );
    assert.equal(editada?.nombre, "Taller de Prueba E.I.R.L.");
    assert.equal(editada?.telefono_secundario, "964 000 000");
    assert.ok(editada?.actualizado);
    const auditoria = await db.query<{ operacion: string; antes: unknown }>(
      "select operacion, antes from public.auditoria where tabla = 'empresa' order by fecha, operacion",
    );
    assert.deepEqual(
      auditoria.rows.map((a) => a.operacion),
      ["INSERT", "UPDATE"],
    );
    assert.ok(auditoria.rows[1].antes);

    // Permisos: ningún otro rol edita la empresa ni el logo; todos la leen.
    for (const rol of ["vendedor", "caja", "mecanico"] as const) {
      await como(rol);
      await assert.rejects(guardar({}), /Acceso denegado/);
      await assert.rejects(
        uno("select public.registrar_logo_empresa_erp('x') as r"),
        /Acceso denegado/,
      );
      await assert.rejects(
        uno("select public.retirar_logo_empresa_erp('motivo') as r"),
        /Acceso denegado/,
      );
      assert.equal(
        (await uno<{ ruc: string }>("select public.empresa_erp() as r"))?.ruc,
        "20600000005",
      );
      await assert.rejects(
        db.query("update public.empresa set nombre = 'x'"),
        /permission denied/,
      );
      assert.equal(
        (await db.query("select id from public.empresa_logos")).rows.length,
        0,
      );
    }
    await db.exec("reset role; set role anon");
    await assert.rejects(
      uno("select public.empresa_erp() as r"),
      /permission denied/,
    );
    await assert.rejects(
      uno("select public.actualizar_empresa_erp('{}') as r"),
      /permission denied/,
    );

    // Logo: se normaliza a PNG y la base solo acepta PNG reales.
    const original = await sharp({
      create: {
        width: 1600,
        height: 400,
        channels: 4,
        background: { r: 120, g: 20, b: 40, alpha: 1 },
      },
    })
      .jpeg()
      .toBuffer();
    const normal = await normalizarLogo(new Uint8Array(original));
    assert.ok(normal.ok);
    const png = normal.ok ? normal.png : Buffer.alloc(0);
    assert.equal((await sharp(png).metadata()).width, 800);
    assert.equal(
      (await normalizarLogo(new TextEncoder().encode("no es imagen"))).ok,
      false,
    );

    await como("admin");
    await assert.rejects(
      uno("select public.registrar_logo_empresa_erp($1) as r", [
        Buffer.from("GIF89a no es png").toString("base64"),
      ]),
      /PNG válida/,
    );
    await assert.rejects(
      uno("select public.retirar_logo_empresa_erp('Sin logo') as r"),
      /ya se usa el logo de respaldo/,
    );
    const primero = await uno<string>(
      "select public.registrar_logo_empresa_erp($1) as r",
      [png.toString("base64")],
    );
    const segundo = await uno<string>(
      "select public.registrar_logo_empresa_erp($1) as r",
      [png.toString("base64")],
    );
    assert.notEqual(primero, segundo);
    const logos = await db.query<{ vigente: boolean; motivo_retiro: string }>(
      "select vigente, motivo_retiro from public.empresa_logos order by subido, vigente",
    );
    assert.deepEqual(
      logos.rows.map((l) => l.vigente),
      [false, true],
      "el logo anterior queda en el historial, no se borra",
    );
    const info = datosEmpresaErp.parse(
      await uno("select public.empresa_erp() as r"),
    );
    assert.deepEqual(
      [info?.logo?.id, info?.logo?.ancho, info?.logo?.alto],
      [segundo, 800, 200],
    );
    // La auditoría del logo no copia la imagen.
    const auditLogo = await uno<Record<string, unknown>>(
      "select despues as r from public.auditoria where tabla = 'empresa_logos' order by fecha desc limit 1",
    );
    assert.ok(auditLogo && !("contenido" in auditLogo));
    // Nada se borra ni se escribe directo en la tabla de logos.
    await assert.rejects(
      db.query("delete from public.empresa_logos"),
      /permission denied/,
    );
    await assert.rejects(
      db.query("select contenido from public.empresa_logos"),
      /permission denied/,
    );

    // Los PDF toman el logo cargado: prepararLogo({}) lo pide a la vista pública
    // (aquí se responde con PGlite como anon, igual que haría PostgREST).
    let consultas = 0;
    const rest = async (url: string) => {
      consultas++;
      const columnas = new URL(url).searchParams.get("select") ?? "";
      assert.match(columnas, /^sha256(,png_base64)?$/);
      await db.exec("reset role; set role anon");
      const r = await db.query(
        `select ${columnas} from public.empresa_logo_publico limit 1`,
      );
      return new Response(JSON.stringify(r.rows), { status: 200 });
    };
    olvidarLogoConfigurado();
    const leido = await leerLogoConfigurado("http://pruebas", "clave", rest, 1);
    assert.ok(leido && Buffer.from(leido.bytes).equals(png));
    assert.equal(consultas, 2);
    // Dentro de la memoria no vuelve a consultar; después solo pregunta el sha256.
    await leerLogoConfigurado("http://pruebas", "clave", rest, 2);
    assert.equal(consultas, 2);
    await leerLogoConfigurado("http://pruebas", "clave", rest, 60_000);
    assert.equal(consultas, 3);
    // Si la base falla o no está configurada, se usa el respaldo.
    olvidarLogoConfigurado();
    assert.equal(
      await leerLogoConfigurado(
        "http://pruebas",
        "clave",
        async () => new Response("{}", { status: 404 }),
      ),
      null,
    );
    assert.equal(await leerLogoConfigurado("", ""), null);

    // Retirar el logo: los PDF vuelven al archivo de respaldo.
    await como("admin");
    await assert.rejects(
      uno("select public.retirar_logo_empresa_erp('  ') as r"),
      /motivo/,
    );
    await uno("select public.retirar_logo_empresa_erp('Logo equivocado') as r");
    olvidarLogoConfigurado();
    assert.equal(
      await leerLogoConfigurado("http://pruebas", "clave", rest, 70_000),
      null,
    );
    assert.ok(await prepararLogo({}, false), "el logo de respaldo existe");
    assert.ok(await prepararLogo({ logo: png }, true), "formato ticket");
    await como("admin");
    assert.equal(
      (
        await db.query(
          "select 1 from public.empresa_logos where motivo_retiro = 'Logo equivocado'",
        )
      ).rows.length,
      1,
    );
  } finally {
    olvidarLogoConfigurado();
    await db.close();
  }
});

import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

/** Usuarios ficticios de prueba, uno por rol (y un segundo vendedor). */
export const usuariosPrueba = {
  admin: "00000000-0000-4000-8000-000000003201",
  caja: "00000000-0000-4000-8000-000000003202",
  vendedor: "00000000-0000-4000-8000-000000003203",
  vendedor2: "00000000-0000-4000-8000-000000003204",
  mecanico: "00000000-0000-4000-8000-000000003205",
} as const;
export type UsuarioPrueba = keyof typeof usuariosPrueba;

/**
 * Base PGlite con todas las migraciones, un usuario por rol y la empresa ficticia.
 * `usar` cambia al usuario indicado con el rol authenticated de Supabase.
 */
export async function baseErp() {
  const db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  for (const archivo of (await readdir("supabase/migrations"))
    .filter((nombre) => nombre.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
  for (const [usuario, id] of Object.entries(usuariosPrueba)) {
    await db.query("insert into auth.users (id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Usuario de prueba',$2,false)",
      [id, usuario.replace(/[0-9]+$/, "")],
    );
  }
  await db.exec(`
    insert into public.empresa (legacy_id,nombre,nombre_comercial,ruc,direccion,ciudad,telefono,whatsapp,email,rubro,eslogan)
    values ('config-empresa','Empresa Ficticia EIRL','Ficticia','20000000001','Av. Prueba 123','Huancayo',
      '000000000','51900000000','prueba@example.com','Taller','Prueba');
  `);
  async function usar(usuario: UsuarioPrueba) {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [
        usuariosPrueba[usuario],
        JSON.stringify({ aal: usuario === "admin" ? "aal2" : "aal1" }),
      ],
    );
  }
  return { db, usar };
}

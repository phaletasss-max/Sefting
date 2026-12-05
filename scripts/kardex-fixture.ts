import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

export const usuarios = {
  admin: "00000000-0000-4000-8000-0000000001a1",
  vendedor: "00000000-0000-4000-8000-0000000001a2",
  caja: "00000000-0000-4000-8000-0000000001a3",
  mecanico: "00000000-0000-4000-8000-0000000001a4",
} as const;
export type Rol = keyof typeof usuarios;

/** Base PGlite con las migraciones hasta `hasta` (incluida) y un usuario por rol. */
export async function baseKardex(hasta?: string) {
  const db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  await aplicarMigraciones(db, (nombre) => !hasta || nombre <= hasta);
  for (const [rol, id] of Object.entries(usuarios)) {
    await db.query("insert into auth.users (id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Usuario de prueba',$2,false)",
      [id, rol],
    );
  }
  const usar = async (rol: Rol) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [
        usuarios[rol],
        JSON.stringify({ aal: rol === "admin" ? "aal2" : "aal1" }),
      ],
    );
  };
  const superusuario = () => db.exec("reset role");
  return { db, usar, superusuario };
}

export async function aplicarMigraciones(
  db: PGlite,
  incluir: (nombre: string) => boolean,
) {
  const archivos = (await readdir("supabase/migrations"))
    .filter((nombre) => nombre.endsWith(".sql") && incluir(nombre))
    .sort();
  for (const archivo of archivos)
    await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
}

/** Registra un proveedor, crea la orden y la recibe. Requiere sesión de admin. */
export async function comprar(
  db: PGlite,
  id: string,
  lineas: {
    producto: string;
    almacen: string;
    cantidad: string;
    costo: string;
  }[],
) {
  const proveedor = "00000000-0000-4000-8000-0000000001f0";
  await db.query(
    "select public.crear_proveedor_erp($1,'Proveedor de prueba',null,null)",
    [proveedor],
  );
  await db.query("select public.crear_compra_erp($1,$2,$3)", [
    id,
    proveedor,
    JSON.stringify(lineas),
  ]);
  await db.query("select public.recibir_compra_erp($1,null,null)", [id]);
}

export const uuid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

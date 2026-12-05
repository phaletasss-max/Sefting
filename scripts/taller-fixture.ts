import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

export const ids = {
  admin: "00000000-0000-4000-8000-000000002101",
  vendedor: "00000000-0000-4000-8000-000000002102",
  caja: "00000000-0000-4000-8000-000000002103",
  mecanico: "00000000-0000-4000-8000-000000002104",
  otro: "00000000-0000-4000-8000-000000002105",
};
export type Rol = keyof typeof ids;

async function migraciones() {
  return (await readdir("supabase/migrations"))
    .filter((x) => x.endsWith(".sql"))
    .sort();
}

/**
 * Base PGlite con las migraciones y un usuario por rol (datos ficticios).
 * «hasta»: aplica solo las migraciones anteriores a ese nombre; «resto» aplica las demás.
 */
/** Aprueba todos los puntos activos del control de calidad de la orden de la visita $1. */
export const aprobarCalidadSql =
  "select public.registrar_control_calidad(o.id,(select jsonb_agg(jsonb_build_object('punto_id',p.id,'ok',true)) from public.control_calidad_puntos p where p.activo),null,true) from public.ordenes_trabajo o where o.visita_id=$1";

export async function prepararTaller(hasta?: string) {
  const db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  const todas = await migraciones();
  const primeras = hasta ? todas.filter((x) => x < hasta) : todas;
  for (const archivo of primeras)
    await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
  for (const [clave, id] of Object.entries(ids)) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
      [id, `Perfil ${clave}`, clave === "otro" ? "mecanico" : clave],
    );
  }
  const resto = async () => {
    await db.exec("reset role");
    for (const archivo of todas.filter((x) => !primeras.includes(x)))
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
  };
  const como = async (rol: Rol) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [ids[rol], JSON.stringify({ aal: "aal2" })],
    );
  };
  const uno = async <T>(sql: string, valores: unknown[] = []) =>
    (await db.query<{ r: T }>(sql, valores)).rows[0]?.r;
  const filas = async <T>(sql: string, valores: unknown[] = []) =>
    (await db.query<T>(sql, valores)).rows;
  let placa = 0;
  const vehiculo = async () => {
    await como("vendedor");
    placa += 1;
    return uno<string>("select public.registrar_vehiculo($1)::text as r", [
      {
        cliente_id: "",
        nombre: "Cliente ficticio " + placa,
        placa: "OTP" + String(placa).padStart(3, "0"),
        marca: "Marca",
        modelo: "Modelo",
        kilometraje: 1000,
      },
    ]);
  };
  /** Registra un vehículo y lo ingresa al taller con su orden de trabajo. */
  const ingresar = async (motivo = "Ruido en la suspensión delantera") => {
    const id = await vehiculo();
    return uno<string>("select public.ingresar_visita_ot($1)::text as r", [
      {
        vehiculo_id: id,
        kilometraje: 1000,
        combustible: "1/2",
        motivo_ingreso: motivo,
        problemas_reportados: "Golpeteo al pasar baches",
      },
    ]);
  };
  const avanzar = (visita: string, estado: string, extra: object = {}) =>
    db.query("select public.avanzar_visita($1)", [
      { id: visita, estado, ...extra },
    ]);
  const orden = (visita: string) =>
    uno<string>(
      "select id::text as r from public.ordenes_trabajo where visita_id=$1",
      [visita],
    );
  /** Lleva una visita hasta «en_proceso» con el mecánico asignado. */
  const enReparacion = async (visita: string, mecanico: Rol = "mecanico") => {
    await como("vendedor");
    await avanzar(visita, "cotizado", {
      descripcion: "Cambio de amortiguadores",
      subtotal: "300",
    });
    await avanzar(visita, "aprobado");
    await avanzar(visita, "en_proceso", {
      operador_id: ids[mecanico],
      instrucciones: "Cambiar amortiguadores delanteros",
      garantia_dias: 90,
    });
  };
  /** Control de calidad aprobado (PT-23.1): la orden queda terminada y la visita lista. */
  const aprobarCalidad = async (visita: string) => {
    await como("vendedor");
    await db.query(aprobarCalidadSql, [visita]);
  };
  return {
    db,
    ids,
    como,
    uno,
    filas,
    vehiculo,
    ingresar,
    avanzar,
    orden,
    enReparacion,
    aprobarCalidad,
    resto,
  };
}

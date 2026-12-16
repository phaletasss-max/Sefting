import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import {
  actaDesdeFormulario,
  puntosRevision,
} from "../src/lib/sistema/actas.ts";

export const idsEvidencia = {
  admin: "00000000-0000-4000-8000-000000000901",
  vendedor: "00000000-0000-4000-8000-000000000902",
  caja: "00000000-0000-4000-8000-000000000903",
  mecanico: "00000000-0000-4000-8000-000000000904",
};
export type RolEvidencia = keyof typeof idsEvidencia;

/** Base PGlite con todas las migraciones, los perfiles de prueba y ayudas para cambiar de rol. */
export async function baseEvidencias() {
  const db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  for (const archivo of (await readdir("supabase/migrations"))
    .filter((x) => x.endsWith(".sql"))
    .sort())
    await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
  for (const [rol, id] of Object.entries(idsEvidencia)) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
      [id, `Perfil ${rol}`, rol],
    );
  }
  let actual: RolEvidencia = "admin";
  const como = async (rol: RolEvidencia) => {
    actual = rol;
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [idsEvidencia[rol], JSON.stringify({ aal: "aal2" })],
    );
  };
  const uno = async <T>(sql: string, valores: unknown[] = []) =>
    (await db.query<{ r: T }>(sql, valores)).rows[0]?.r;
  /** Simula la subida a Storage con el rol actual: aplica las políticas del bucket. */
  const subir = async (ruta: string, tipo = "image/jpeg", tamano = 250_000) => {
    await db.query(
      "insert into storage.objects(bucket_id,name,owner_id,metadata) values('evidencias',$1,$2,$3)",
      [ruta, idsEvidencia[actual], { mimetype: tipo, size: tamano }],
    );
    return ruta;
  };
  const foto = (vehiculo: string) =>
    subir(`vehiculo/${vehiculo}/foto-${randomUUID()}.jpg`);
  /** Las cinco vistas obligatorias subidas por el rol actual. */
  const cincoFotos = async (vehiculo: string) =>
    Promise.all(
      ["frente", "posterior", "izquierda", "derecha", "tablero"].map(
        async (tipo) => ({ tipo, ruta: await foto(vehiculo) }),
      ),
    );
  /** Un vehículo nuevo registrado como admin. */
  const vehiculo = async (placa: string) => {
    await como("admin");
    return (await uno<string>("select public.registrar_vehiculo($1)::text r", [
      {
        cliente_id: "",
        nombre: "Cliente ficticio " + placa,
        documento: "",
        telefono: "",
        placa,
        marca: "Toyota",
        modelo: "Yaris",
        kilometraje: 1000,
        anio: "2020",
        color: "",
        vin: "",
      },
    ]))!;
  };
  return { db, como, uno, subir, foto, cincoFotos, vehiculo };
}

/** Datos de un acta con todos los puntos «bien» salvo los cambios indicados. */
export function datosActa(
  tipo: "ingreso" | "salida",
  cambios: Record<string, string> = {},
) {
  const r = actaDesdeFormulario(
    {
      combustible: "1/2",
      ...Object.fromEntries(
        puntosRevision.map(([clave]) => [`revision_${clave}`, "bien"]),
      ),
      ...(tipo === "salida"
        ? {
            firmante_nombre: "Rosa Díaz",
            firmante_calidad: "conductor",
            conforme: "si",
          }
        : {}),
      ...cambios,
    },
    tipo,
  );
  assert.ok(r.ok, r.ok ? "" : r.error);
  // PT-21.1: el ingreso exige el motivo, que queda en la orden de trabajo.
  // PT-20/21: al recibir solo se registra la recepción (como el formulario del panel); la
  // revisión y el firmante forman el acta de ingreso, que se emite tras la autorización.
  return tipo === "ingreso"
    ? {
        motivo_ingreso: "Mantenimiento preventivo",
        combustible: r.datos.combustible,
      }
    : r.datos;
}

/** Acta de ingreso completa, para emitirla con completar_acta después de la autorización. */
export function actaIngreso(cambios: Record<string, string> = {}) {
  const r = actaDesdeFormulario(
    {
      combustible: "1/2",
      ...Object.fromEntries(
        puntosRevision.map(([clave]) => [`revision_${clave}`, "bien"]),
      ),
      ...cambios,
    },
    "ingreso",
  );
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.datos;
}

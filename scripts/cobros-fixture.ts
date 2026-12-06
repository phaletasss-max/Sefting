// Base PGlite compartida por los tests de cobros de clientes (PT-28 y PT-15):
// aplica todas las migraciones, crea un usuario por rol y ayuda a armar visitas,
// cotizaciones aprobadas y ventas con datos ficticios.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

export const roles = {
  admin: randomUUID(),
  vendedor: randomUUID(),
  caja: randomUUID(),
  mecanico: randomUUID(),
};
export type Rol = keyof typeof roles;
export const denegada = { code: "42501" };
export const invalida = { code: "22023" };

export function lineaServicio(
  precio: string,
  descripcion = "Servicio ficticio",
) {
  return {
    producto_id: null,
    tipo: null,
    descripcion,
    unidad: "SERV",
    cantidad: "1",
    precio,
    descuento: "0",
    afectacion: "gravado",
  };
}

export async function crearBase() {
  const db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  await db.exec(
    "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);",
  );
  const migraciones = (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql"))
    .sort();
  for (const archivo of migraciones)
    await db.exec(await readFile("supabase/migrations/" + archivo, "utf8"));
  await db.exec("reset role");
  for (const [rol, id] of Object.entries(roles)) {
    await db.query("insert into auth.users (id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id, nombre, rol, debe_cambiar_password) values ($1, $2, $3, false)",
      [id, "Usuario " + rol, rol],
    );
  }
  let placas = 0;

  async function como(rol: Rol, aal = "aal2") {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
      [roles[rol], JSON.stringify({ aal })],
    );
  }

  async function valor<T>(sql: string, parametros: unknown[] = []) {
    const { rows } = await db.query<{ dato: T }>(sql, parametros);
    assert.equal(rows.length, 1);
    return rows[0].dato;
  }

  /** Registra vehículo y visita (como admin) y devuelve sus ids. */
  async function ingresarVisita(
    cliente = "Cliente ficticio de taller",
    documento = "12345678",
  ) {
    await como("admin");
    const placa = "CBR" + String(++placas).padStart(3, "0");
    const vehiculo = await valor<string>(
      "select public.registrar_vehiculo($1) as dato",
      [
        {
          nombre: cliente,
          documento,
          placa,
          marca: "Marca ficticia",
          modelo: "Modelo ficticio",
          kilometraje: 1000,
        },
      ],
    );
    const visita = await valor<string>(
      "select public.ingresar_visita($1) as dato",
      [{ vehiculo_id: vehiculo, kilometraje: 1000 }],
    );
    const cliente_id = await valor<string>(
      "select cliente_id as dato from public.visitas where id = $1",
      [visita],
    );
    return { vehiculo, visita, cliente: cliente_id, placa };
  }

  /** Cotización aprobada de taller (visita) o de mostrador (cliente o nombre libre). */
  async function cotizacionAprobada(
    origen: { visita?: string; cliente?: string; libre?: string },
    precio: string,
  ) {
    await como("admin");
    const id = await valor<string>(
      "select public.crear_cotizacion($1, $2, $3, $4, 7, '', '', $5) as dato",
      [
        randomUUID(),
        origen.visita ?? null,
        origen.cliente ?? null,
        origen.libre ?? null,
        [lineaServicio(precio)],
      ],
    );
    await valor("select public.enviar_cotizacion($1) as dato", [id]);
    await valor("select public.aprobar_cotizacion($1, $2, $3) as dato", [
      id,
      "Aprobador ficticio",
      "whatsapp",
    ]);
    return id;
  }

  async function convertir(cotizacion: string) {
    await como("admin");
    return valor<string>("select public.convertir_cotizacion($1) as dato", [
      cotizacion,
    ]);
  }

  async function abrirTurno(rol: Rol, apertura = "0") {
    await como(rol);
    return valor<string>("select public.abrir_turno_caja($1, $2) as dato", [
      randomUUID(),
      apertura,
    ]);
  }

  async function cobrar(
    venta: string,
    importe: string,
    medio = "transferencia",
  ) {
    await como("caja");
    return valor<string>(
      "select public.registrar_cobro_taller($1, $2, $3, $4, $5) as dato",
      [
        randomUUID(),
        venta,
        importe,
        medio,
        medio === "efectivo" ? null : "OP-1",
      ],
    );
  }

  return {
    db,
    como,
    valor,
    ingresarVisita,
    cotizacionAprobada,
    convertir,
    abrirTurno,
    cobrar,
  };
}

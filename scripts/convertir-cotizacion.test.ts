import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  calcularSeguimiento,
  filtrosSeguimiento,
  filaSeguimiento,
  hojaSeguimiento,
} from "../src/lib/sistema/seguimiento-cotizaciones.ts";
import { prepararCotizacionDocumento } from "../src/lib/sistema/cotizacion-documento.ts";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

const roles = {
  admin: randomUUID(),
  vendedor: randomUUID(),
  caja: randomUUID(),
  mecanico: randomUUID(),
};
const denegada = { code: "42501" };
const invalida = { code: "22023" };

const lineas = [
  {
    producto_id: null,
    tipo: null,
    descripcion: "Servicio técnico ficticio",
    unidad: "SERV",
    cantidad: "1",
    precio: "118.00",
    descuento: "0",
    afectacion: "gravado",
  },
  {
    producto_id: null,
    tipo: null,
    descripcion: "Repuesto exonerado ficticio",
    unidad: "NIU",
    cantidad: "2",
    precio: "15.50",
    descuento: "1.00",
    afectacion: "exonerado",
  },
];

let db: PGlite;
let secuenciaVehiculo = 0;

async function como(rol: keyof typeof roles, aal = "aal2") {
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

async function ingresarVisita() {
  const vehiculo = await valor<string>(
    "select public.registrar_vehiculo($1) as dato",
    [
      {
        nombre: "Cliente ficticio de taller",
        documento: "12345678",
        placa: "CNV" + String(++secuenciaVehiculo).padStart(3, "0"),
        marca: "Marca ficticia",
        modelo: "Modelo ficticio",
        kilometraje: 1000,
      },
    ],
  );
  return valor<string>("select public.ingresar_visita($1) as dato", [
    { vehiculo_id: vehiculo, kilometraje: 1000 },
  ]);
}

before(async () => {
  db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  await db.exec(
    "create schema if not exists supabase_migrations; create table if not exists supabase_migrations.schema_migrations (version text primary key, name text);",
  );
  const migraciones = (await readdir("supabase/migrations"))
    .filter((f) => f.endsWith(".sql") && f < "20261207060000")
    .sort();
  for (const archivo of migraciones) {
    await db.exec(await readFile("supabase/migrations/" + archivo, "utf8"));
  }
  await db.exec(
    await readFile(
      "supabase/aplicar-produccion-convertir-cotizacion.sql",
      "utf8",
    ),
  );
  await db.exec("reset role");
  for (const [rol, id] of Object.entries(roles)) {
    await db.query("insert into auth.users (id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id, nombre, rol, debe_cambiar_password) values ($1, $2, $3, false)",
      [id, "Usuario " + rol, rol],
    );
  }
});

after(async () => {
  await db?.close();
});

test("convierte una cotización de mostrador aprobada a venta con los mismos totales y líneas", async () => {
  await como("vendedor");
  const cotizacion = await valor<string>(
    "select public.crear_cotizacion($1, null, null, $2, 7, 'Al contado', '', $3) as dato",
    [randomUUID(), "Cliente ficticio mostrador", lineas],
  );
  await valor("select public.enviar_cotizacion($1) as dato", [cotizacion]);
  await valor("select public.aprobar_cotizacion($1, $2, $3) as dato", [
    cotizacion,
    "Cliente ficticio mostrador",
    "whatsapp",
  ]);

  const venta = await valor<string>(
    "select public.convertir_cotizacion($1) as dato",
    [cotizacion],
  );
  // Idempotencia: reintentar devuelve la misma venta
  const ventaRepetida = await valor<string>(
    "select public.convertir_cotizacion($1) as dato",
    [cotizacion],
  );
  assert.equal(ventaRepetida, venta);

  const {
    rows: [c],
  } = await db.query<{
    estado: string;
    venta_id: string | null;
    subtotal: string;
    igv: string;
    total: string;
  }>(
    "select estado, venta_id, subtotal, igv, total from public.resumen_cotizaciones_erp where id = $1",
    [cotizacion],
  );
  assert.equal(c.estado, "convertida");
  assert.equal(c.venta_id, venta);

  const {
    rows: [v],
  } = await db.query<{
    cotizacion_id: string;
    visita_id: string | null;
    cliente: string;
    placa: string | null;
    subtotal: string;
    igv: string;
    total: string;
  }>(
    "select cotizacion_id, visita_id, cliente, placa, subtotal, igv, total from public.ventas_taller where id = $1",
    [venta],
  );
  assert.equal(v.cotizacion_id, cotizacion);
  assert.equal(v.visita_id, null);
  assert.equal(v.placa, null);
  assert.equal(v.cliente, "Cliente ficticio mostrador");
  assert.equal(v.subtotal, c.subtotal);
  assert.equal(v.igv, c.igv);
  assert.equal(v.total, c.total);

  const { rows: items } = await db.query<{
    orden: number;
    tipo: string;
    descripcion: string;
    cantidad: string;
  }>(
    "select orden, tipo, descripcion, cantidad from public.ventas_taller_items where venta_id = $1 order by orden",
    [venta],
  );
  assert.equal(items.length, 2);
  assert.equal(items[0].descripcion, "Servicio técnico ficticio");
  assert.equal(items[1].descripcion, "Repuesto exonerado ficticio");

  const doc = await valor<{ venta: { id: string; total: number } }>(
    "select public.documento_venta_erp($1) as dato",
    [venta],
  );
  assert.equal(doc.venta.id, venta);
  assert.equal(doc.venta.total, Number(c.total));
});

test("convierte una cotización de taller aprobada y la anulación sin cobros libera la cotización", async () => {
  await como("admin");
  const visita = await ingresarVisita();
  const cotizacion = await valor<string>(
    "select public.crear_cotizacion($1, $2, null, null, 7, '', '30 días', $3) as dato",
    [randomUUID(), visita, lineas],
  );
  await valor("select public.enviar_cotizacion($1) as dato", [cotizacion]);
  await valor("select public.aprobar_cotizacion($1, $2, $3) as dato", [
    cotizacion,
    "Propietario ficticio",
    "firma",
  ]);

  const venta = await valor<string>(
    "select public.convertir_cotizacion($1) as dato",
    [cotizacion],
  );
  const {
    rows: [v],
  } = await db.query<{
    visita_id: string;
    cotizacion_id: string;
    placa: string;
    subtotal: string;
    igv: string;
    total: string;
  }>(
    "select visita_id, cotizacion_id, placa, subtotal, igv, total from public.ventas_taller where id = $1",
    [venta],
  );
  assert.equal(v.visita_id, visita);
  assert.equal(v.cotizacion_id, cotizacion);
  assert.match(v.placa, /^CNV/);
  assert.equal(v.total, "148.00");

  // Anular sin cobros libera la cotización de vuelta a aprobada
  await db.query("select public.anular_venta_mostrador($1, $2)", [
    venta,
    "Corrección antes de cobrar",
  ]);
  const {
    rows: [c],
  } = await db.query<{
    estado: string;
    venta_id: string | null;
  }>("select estado, venta_id from public.cotizaciones_erp where id = $1", [
    cotizacion,
  ]);
  assert.equal(c.estado, "aprobada");
  assert.equal(c.venta_id, null);

  // Se puede volver a convertir generando una venta nueva
  const segundaVenta = await valor<string>(
    "select public.convertir_cotizacion($1) as dato",
    [cotizacion],
  );
  assert.notEqual(segundaVenta, venta);
});

test("rechaza estados inválidos, importe cero y roles sin permiso", async () => {
  await como("vendedor");
  const borrador = await valor<string>(
    "select public.crear_cotizacion($1, null, null, $2, 7, '', '', $3) as dato",
    [randomUUID(), "Cliente borrador", lineas],
  );
  await assert.rejects(
    db.query("select public.convertir_cotizacion($1)", [borrador]),
    invalida,
  );

  await valor("select public.enviar_cotizacion($1) as dato", [borrador]);
  await assert.rejects(
    db.query("select public.convertir_cotizacion($1)", [borrador]),
    invalida,
  );

  const cero = await valor<string>(
    "select public.crear_cotizacion($1, null, null, $2, 7, '', '', $3) as dato",
    [
      randomUUID(),
      "Cliente importe cero",
      [
        {
          producto_id: null,
          tipo: null,
          descripcion: "Inspección de cortesía",
          unidad: "SERV",
          cantidad: "1",
          precio: "0.00",
          descuento: "0",
          afectacion: "exonerado",
        },
      ],
    ],
  );
  await valor("select public.enviar_cotizacion($1) as dato", [cero]);
  await valor("select public.aprobar_cotizacion($1, $2, $3) as dato", [
    cero,
    "Cliente importe cero",
    "llamada",
  ]);
  await assert.rejects(
    db.query("select public.convertir_cotizacion($1)", [cero]),
    invalida,
  );

  await valor("select public.aprobar_cotizacion($1, $2, $3) as dato", [
    borrador,
    "Cliente borrador",
    "correo",
  ]);
  await como("caja");
  await assert.rejects(
    db.query("select public.convertir_cotizacion($1)", [borrador]),
    denegada,
  );
  await como("mecanico");
  await assert.rejects(
    db.query("select public.convertir_cotizacion($1)", [borrador]),
    denegada,
  );
});

test("el PDF oficial concilia los datos de la vista real por versión", async () => {
  await como("vendedor");
  const id = await valor<string>(
    "select public.crear_cotizacion($1, null, null, $2, 7, 'Al contado', '', $3) as dato",
    [randomUUID(), "Cliente ficticio PDF", lineas],
  );
  const q = await valor<unknown>(
    "select to_jsonb(q) as dato from public.resumen_cotizaciones_erp q where q.id=$1",
    [id],
  );
  const d = prepararCotizacionDocumento(
    q,
    {
      nombre: "Empresa ficticia",
      ruc: "20123456789",
      direccion: "",
      telefono: "",
    },
    { hoy: "2026-12-07" },
  );
  assert.ok(d);
  assert.equal(d.lineas.length, 2);
  assert.equal(d.total, 148);
  assert.equal(d.subtotal, 130);
  assert.equal(d.igv, 18);
  assert.equal(d.descuento, 1);
  await como("mecanico", "aal1");
  const ocultas = await db.query(
    "select id from public.resumen_cotizaciones_erp where id=$1",
    [id],
  );
  assert.equal(ocultas.rows.length, 0);
});

test("dashboard y Excel concilian cotizaciones de la base por vendedor", async () => {
  await como("vendedor");
  const id = await valor<string>(
    "select public.crear_cotizacion($1, null, null, $2, 7, 'Al contado', '', $3) as dato",
    [randomUUID(), "Cliente ficticio dashboard", lineas],
  );
  await valor("select public.enviar_cotizacion($1) as dato", [id]);
  await valor("select public.aprobar_cotizacion($1,$2,$3) as dato", [
    id,
    "Cliente ficticio dashboard",
    "firma",
  ]);
  const raw = await valor<unknown>(
    "select to_jsonb(q) as dato from public.cotizaciones_erp q where q.id=$1",
    [id],
  );
  const fila = filaSeguimiento.parse(raw);
  const f = filtrosSeguimiento(
    Number(fila.enviada_en.slice(0, 4)),
    String(Number(fila.enviada_en.slice(5, 7))),
    roles.vendedor,
  );
  const m = calcularSeguimiento([fila], f.hoy);
  assert.equal(m.enviadas, 1);
  assert.equal(m.aprobadas, 1);
  assert.equal(m.tasa, 1);
  const h = hojaSeguimiento(
    f,
    [fila],
    new Map([[roles.vendedor, "Vendedor ficticio"]]),
  );
  assert.equal(h.filas[7][5], 100);
  assert.equal(h.filas[7][1], 1);
  await como("mecanico", "aal1");
  const q = await db.query(
    "select id from public.cotizaciones_erp where id=$1",
    [id],
  );
  assert.equal(q.rows.length, 0);
});

test("el paquete SQL de producción rechaza una segunda aplicación", async () => {
  await db.exec("reset role");
  const sql = await readFile(
    "supabase/aplicar-produccion-convertir-cotizacion.sql",
    "utf8",
  );
  await assert.rejects(db.exec(sql), /ya se aplicaron/i);
});

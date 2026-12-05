import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

const version = "20261206000400";
const migracion = "cotizacion_visita";
const roles = {
  admin: randomUUID(),
  vendedor: randomUUID(),
  caja: randomUUID(),
  mecanico: randomUUID(),
};
const denegada = { code: "42501" };
const invalida = { code: "22023" };
const motivoRetiro = "El cliente pospuso el servicio";
const lineas = [
  {
    producto_id: null,
    tipo: null,
    descripcion: "Revisión ficticia del vehículo",
    unidad: "SERV",
    cantidad: "1",
    precio: "118.00",
    descuento: "0",
    afectacion: "gravado",
  },
  {
    producto_id: null,
    tipo: null,
    descripcion: "Partida exonerada ficticia",
    unidad: "NIU",
    cantidad: "2",
    precio: "4.50",
    descuento: "0",
    afectacion: "exonerado",
  },
];

let db: PGlite;
let paquete: string;
let visitaPrevia: string;
let unicaPrevia: string;
let visitaAmbigua: string;
let ambiguas: string[];
let visitaEnviadaPrevia: string;
let enviadaPrevia: string;
let visitaGlobal: string;
let borradorGlobal: string;
let aprobadaConGlobal: string;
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
        nombre: "Cliente ficticio del taller",
        placa: "TEST" + String(++secuenciaVehiculo).padStart(3, "0"),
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

function crear(visita: string | null) {
  return valor<string>(
    "select public.crear_cotizacion($1,$2,null,$3,7,'Al contado','',$4) as dato",
    [
      randomUUID(),
      visita,
      visita ? null : "Cliente ficticio de mostrador",
      lineas,
    ],
  );
}

function enviar(cotizacion: string) {
  return valor<string>("select public.enviar_cotizacion($1) as dato", [
    cotizacion,
  ]);
}

function aprobar(cotizacion: string) {
  return valor<string>(
    "select public.aprobar_cotizacion($1,'Autorizante ficticio','firma') as dato",
    [cotizacion],
  );
}

async function cotizar(visita: string | null) {
  return enviar(await crear(visita));
}

function avanzar(visita: string, estado: string, datos: object = {}) {
  return db.query("select public.avanzar_visita($1)", [
    { id: visita, estado, ...datos },
  ]);
}

function retirar(visita: string, motivo = motivoRetiro) {
  return db.query("select public.retirar_sin_trabajo($1,$2,1001,'{}'::jsonb)", [
    visita,
    motivo,
  ]);
}

function visitaActual(visita: string) {
  return valor<{ estado: string; cotizacion_aprobada_id: string | null }>(
    "select jsonb_build_object('estado',estado,'cotizacion_aprobada_id',cotizacion_aprobada_id) as dato from public.visitas where id = $1",
    [visita],
  );
}

function estadoCotizacion(cotizacion: string) {
  return valor<string>(
    "select estado as dato from public.cotizaciones_erp where id = $1",
    [cotizacion],
  );
}

function datosCotizacion(cotizacion: string) {
  return valor<{
    estado: string;
    visita_id: string | null;
    enviada_por: string | null;
    aprobada_por: string | null;
    rechazada_por: string | null;
    motivo_rechazo: string | null;
    total: number;
  }>(
    "select to_jsonb(q) as dato from public.cotizaciones_erp q where id = $1",
    [cotizacion],
  );
}

const orden = {
  operador_id: roles.mecanico,
  instrucciones: "Realizar los trabajos autorizados en la cotización",
  garantia_dias: 30,
};

before(async () => {
  db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  paquete = await readFile(
    "supabase/aplicar-produccion-cotizacion-visita.sql",
    "utf8",
  );
  const archivos = (await readdir("supabase/migrations")).sort();
  for (const archivo of archivos) {
    if (!archivo.endsWith(".sql") || archivo >= version) continue;
    if (archivo === "20261206000300_cotizaciones_pantalla.sql") {
      await assert.rejects(db.exec(paquete), /Falta una migración anterior/);
      await db.exec("rollback");
    }
    await db.exec(await readFile("supabase/migrations/" + archivo, "utf8"));
  }
  await db.exec(
    "create schema supabase_migrations; create table supabase_migrations.schema_migrations (version text primary key, name text);",
  );
  for (const [rol, id] of Object.entries(roles)) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$2,false)",
      [id, rol],
    );
  }
  await como("vendedor");
  visitaPrevia = await ingresarVisita();
  unicaPrevia = await aprobar(await cotizar(visitaPrevia));
  visitaAmbigua = await ingresarVisita();
  ambiguas = [
    await aprobar(await cotizar(visitaAmbigua)),
    await aprobar(await cotizar(visitaAmbigua)),
  ];
  visitaEnviadaPrevia = await ingresarVisita();
  enviadaPrevia = await cotizar(visitaEnviadaPrevia);
  visitaGlobal = await ingresarVisita();
  await avanzar(visitaGlobal, "cotizado", {
    descripcion: "Presupuesto global ficticio",
    subtotal: "100.00",
  });
  aprobadaConGlobal = await aprobar(await cotizar(visitaGlobal));
  borradorGlobal = await crear(visitaGlobal);
  await db.exec("reset role");
  await db.exec(paquete);
});

after(async () => {
  await db?.close();
});

test("el paquete se aplica una vez y enlaza solo una aprobación previa sin conflicto", async () => {
  assert.equal(
    await valor(
      "select name as dato from supabase_migrations.schema_migrations where version = $1",
      [version],
    ),
    migracion,
  );
  await assert.rejects(db.exec(paquete), /Estas migraciones ya se aplicaron/);
  await db.exec("rollback");
  const { rows } = await db.query<{ migracion: string; aplicada: boolean }>(
    await readFile("supabase/diagnostico-migraciones.sql", "utf8"),
  );
  assert.equal(
    rows.find((fila) => fila.migracion === version + "_" + migracion)?.aplicada,
    true,
  );
  await como("caja");
  assert.deepEqual(await visitaActual(visitaPrevia), {
    estado: "aprobado",
    cotizacion_aprobada_id: unicaPrevia,
  });
  assert.deepEqual(await visitaActual(visitaAmbigua), {
    estado: "ingresado",
    cotizacion_aprobada_id: null,
  });
  for (const id of ambiguas)
    assert.equal(await estadoCotizacion(id), "aprobada");
  assert.deepEqual(await visitaActual(visitaGlobal), {
    estado: "cotizado",
    cotizacion_aprobada_id: null,
  });
  assert.equal(await estadoCotizacion(aprobadaConGlobal), "aprobada");
  await db.exec("reset role");
  await assert.rejects(
    db.query(
      "update public.visitas set estado='aprobado', cotizacion_aprobada_id=$1 where id=$2",
      [unicaPrevia, visitaAmbigua],
    ),
    { code: "23503" },
  );
  await como("vendedor");
  assert.equal(await enviar(enviadaPrevia), enviadaPrevia);
  assert.deepEqual(await visitaActual(visitaEnviadaPrevia), {
    estado: "cotizado",
    cotizacion_aprobada_id: null,
  });
  await aprobar(enviadaPrevia);
  assert.deepEqual(await visitaActual(visitaEnviadaPrevia), {
    estado: "aprobado",
    cotizacion_aprobada_id: enviadaPrevia,
  });
});

test("enviar y aprobar una cotización del taller avanza la visita una sola vez con la versión elegida", async () => {
  await como("vendedor");
  const visita = await ingresarVisita();
  const elegida = await crear(visita);
  const alternativa = await crear(visita);
  assert.deepEqual(await visitaActual(visita), {
    estado: "ingresado",
    cotizacion_aprobada_id: null,
  });
  await assert.rejects(aprobar(elegida), invalida);
  assert.equal(await estadoCotizacion(elegida), "borrador");
  await enviar(elegida);
  assert.equal(await enviar(elegida), elegida);
  await enviar(alternativa);
  assert.deepEqual(await visitaActual(visita), {
    estado: "cotizado",
    cotizacion_aprobada_id: null,
  });
  await assert.rejects(avanzar(visita, "aprobado"), invalida);
  assert.equal(await aprobar(elegida), elegida);
  assert.equal(await aprobar(elegida), elegida);
  await assert.rejects(aprobar(alternativa), invalida);
  const aprobada = await datosCotizacion(elegida);
  assert.equal(aprobada.estado, "aprobada");
  assert.equal(aprobada.total, 127);
  assert.equal(aprobada.enviada_por, roles.vendedor);
  assert.equal(aprobada.aprobada_por, roles.vendedor);
  assert.equal(await estadoCotizacion(alternativa), "enviada");
  assert.deepEqual(await visitaActual(visita), {
    estado: "aprobado",
    cotizacion_aprobada_id: elegida,
  });
  await como("admin");
  assert.equal(
    await valor(
      "select count(*)::integer as dato from public.auditoria where tabla = 'visitas' and registro_id = $1 and despues->>'cotizacion_aprobada_id' = $2",
      [visita, elegida],
    ),
    1,
  );
});

test("la cotización oficial permite crear la orden y mantiene el bloqueo de entrega sin venta", async () => {
  await como("vendedor");
  const visita = await ingresarVisita();
  const cotizacion = await aprobar(await cotizar(visita));
  await avanzar(visita, "en_proceso", orden);
  assert.deepEqual(await visitaActual(visita), {
    estado: "en_proceso",
    cotizacion_aprobada_id: cotizacion,
  });
  await assert.rejects(retirar(visita), invalida);

  await como("mecanico", "aal1");
  const { rows } = await db.query<{ descripcion: string; operador_id: string }>(
    "select descripcion, operador_id from public.ordenes_trabajo where visita_id=$1",
    [visita],
  );
  assert.deepEqual(rows, [
    { descripcion: orden.instrucciones, operador_id: roles.mecanico },
  ]);
  assert.deepEqual(
    (
      await db.query("select id from public.cotizaciones_erp where id=$1", [
        cotizacion,
      ])
    ).rows,
    [],
  );
  await avanzar(visita, "listo");

  await como("vendedor");
  const entrega = await valor<{
    requiere_cobro: boolean;
    habilitada: boolean;
    venta_id: string | null;
    total: number;
    saldo: number;
  }>("select public.estado_entrega_erp($1) as dato", [visita]);
  assert.equal(entrega.requiere_cobro, true);
  assert.equal(entrega.habilitada, false);
  assert.equal(entrega.venta_id, null);
  assert.equal(entrega.total, 127);
  assert.equal(entrega.saldo, 127);
  await assert.rejects(avanzar(visita, "entregado", { kilometraje: 1001 }), {
    code: "22023",
    message: /Registra la venta del servicio/,
  });
  assert.equal((await visitaActual(visita)).estado, "listo");
  assert.equal(
    await valor(
      "select count(*)::integer as dato from public.actas where visita_id = $1 and tipo = 'salida'",
      [visita],
    ),
    0,
  );
});

test("el retiro previo al trabajo conserva la aprobación histórica y rechaza las alternativas enviadas", async () => {
  await como("vendedor");
  const visita = await ingresarVisita();
  const oficial = await cotizar(visita);
  const alternativa = await cotizar(visita);
  await aprobar(oficial);
  await assert.rejects(retirar(visita, ""), invalida);
  assert.equal((await visitaActual(visita)).cotizacion_aprobada_id, oficial);
  await retirar(visita);
  assert.deepEqual(await visitaActual(visita), {
    estado: "entregado",
    cotizacion_aprobada_id: null,
  });
  assert.equal(await estadoCotizacion(oficial), "aprobada");
  const rechazada = await datosCotizacion(alternativa);
  assert.equal(rechazada.estado, "rechazada");
  assert.equal(rechazada.rechazada_por, roles.vendedor);
  assert.equal(rechazada.motivo_rechazo, motivoRetiro);
  assert.match(
    await valor<string>(
      "select observaciones as dato from public.actas where visita_id = $1 and tipo = 'salida'",
      [visita],
    ),
    new RegExp(motivoRetiro),
  );
});

test("la autorización del taller respeta roles, vencimiento y presupuestos globales", async () => {
  await como("vendedor");
  const visita = await ingresarVisita();
  const cotizacion = await crear(visita);
  await como("caja");
  await assert.rejects(enviar(cotizacion), denegada);
  await como("vendedor");
  assert.equal((await visitaActual(visita)).estado, "ingresado");
  await enviar(cotizacion);
  await como("admin", "aal1");
  await assert.rejects(aprobar(cotizacion), denegada);
  await db.exec("reset role");
  await db.query(
    "update public.cotizaciones_erp set vence = (clock_timestamp() at time zone 'America/Lima')::date - 1 where id = $1",
    [cotizacion],
  );
  await como("vendedor");
  await assert.rejects(aprobar(cotizacion), {
    code: "22023",
    message: /vencida/,
  });
  assert.deepEqual(await visitaActual(visita), {
    estado: "cotizado",
    cotizacion_aprobada_id: null,
  });
  await assert.rejects(enviar(borradorGlobal), invalida);
  assert.equal(await estadoCotizacion(borradorGlobal), "borrador");
  await avanzar(visitaGlobal, "aprobado");
  assert.deepEqual(await visitaActual(visitaGlobal), {
    estado: "aprobado",
    cotizacion_aprobada_id: null,
  });
  await avanzar(visitaGlobal, "en_proceso", orden);
  assert.equal((await visitaActual(visitaGlobal)).estado, "en_proceso");

  const mostrador = await aprobar(await cotizar(null));
  const resultado = await datosCotizacion(mostrador);
  assert.equal(resultado.estado, "aprobada");
  assert.equal(resultado.visita_id, null);
});

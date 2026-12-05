import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

const versionMigracion = "20261206000200";
const nombreMigracion = "cotizaciones_estados";
const roles = {
  admin: randomUUID(),
  vendedor: randomUUID(),
  caja: randomUUID(),
  mecanico: randomUUID(),
};
const linea = {
  producto_id: null,
  tipo: null,
  descripcion: "Inspección ficticia",
  unidad: "SERV",
  cantidad: "1",
  precio: "118.00",
  descuento: "0.00",
  afectacion: "gravado",
};
const exonerada = {
  ...linea,
  descripcion: "Línea exonerada ficticia",
  precio: "6.20",
  afectacion: "exonerado",
};
const denegada = { code: "42501" };
const invalida = { code: "22023" };

type Resumen = {
  codigo: string;
  version: number;
  revision: number;
  origen: string;
  cliente: string;
  estado: string;
  vence: string;
  condiciones: string;
  subtotal: number;
  igv: number;
  total: number;
  reemplazada_por: string | null;
  enviada_en: string | null;
  aprobada_en: string | null;
  aprobada_nombre: string | null;
  aprobada_medio: string | null;
  rechazada_en: string | null;
  motivo_rechazo: string | null;
  lineas: { id: string; descripcion: string; total: number }[];
};

let db: PGlite;
let paquete: string;
let borradorPrevio: string;
let visitaGlobal: string;
let presupuestoGlobal: string;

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

function resumen(id: string) {
  return valor<Resumen>(
    "select to_jsonb(q) as dato from public.resumen_cotizaciones_erp q where q.id = $1",
    [id],
  );
}

function crear(id = randomUUID(), lineas = [linea, exonerada]) {
  return valor<string>(
    "select public.crear_cotizacion($1, null, null, 'Cliente ficticio', 7, 'Al contado', '30 días', $2) as dato",
    [id, lineas],
  );
}

function guardar(
  id: string,
  revision: number,
  solicitud = randomUUID(),
  lineas: object[] = [{ ...linea, precio: "59.00" }],
) {
  return valor<string>(
    "select public.guardar_borrador($1, $2, $3, 7, 'Pago acordado', '30 días', $4) as dato",
    [id, solicitud, revision, lineas],
  );
}

function enviar(id: string) {
  return db.query("select public.enviar_cotizacion($1)", [id]);
}

function aprobar(id: string, medio = "whatsapp", nombre = "Cliente ficticio") {
  return db.query("select public.aprobar_cotizacion($1, $2, $3)", [
    id,
    nombre,
    medio,
  ]);
}

function rechazar(id: string, motivo = "El cliente aplazó el servicio") {
  return db.query("select public.rechazar_cotizacion($1, $2)", [id, motivo]);
}

function vencer(id?: string) {
  return id
    ? db.query("select public.vencer_cotizaciones($1)", [id])
    : db.query("select public.vencer_cotizaciones()");
}

before(async () => {
  db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  paquete = await readFile(
    "supabase/aplicar-produccion-cotizaciones-estados.sql",
    "utf8",
  );
  const archivos = (await readdir("supabase/migrations")).sort();
  for (const archivo of archivos) {
    if (!archivo.endsWith(".sql") || archivo >= versionMigracion) continue;
    if (archivo === "20261206000100_cotizaciones_erp.sql") {
      await assert.rejects(db.exec(paquete), /Falta una migración anterior/);
      await db.exec("rollback");
    }
    await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
  }
  await db.exec(`
    create schema supabase_migrations;
    create table supabase_migrations.schema_migrations (version text primary key, name text);
    insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo)
    values ('SERV-PT032','Servicio ficticio del catálogo','Servicios','','','SERV','servicio',true);
  `);
  for (const [rol, id] of Object.entries(roles)) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$2,false)",
      [id, rol],
    );
  }
  await como("vendedor");
  borradorPrevio = await valor<string>(
    "select public.crear_borrador_cotizacion_erp($1,null,null,'Cliente anterior ficticio',7,'','',$2) as dato",
    [randomUUID(), [linea, exonerada]],
  );
  const vehiculo = await valor<string>(
    "select public.registrar_vehiculo($1) as dato",
    [
      {
        nombre: "Cliente ficticio del taller",
        placa: "DEMO32",
        marca: "Marca",
        modelo: "Modelo",
        kilometraje: 1000,
      },
    ],
  );
  visitaGlobal = await valor<string>(
    "select public.ingresar_visita($1) as dato",
    [{ vehiculo_id: vehiculo, kilometraje: 1000 }],
  );
  await db.query("select public.avanzar_visita($1)", [
    {
      id: visitaGlobal,
      estado: "cotizado",
      descripcion: "Presupuesto global ficticio",
      subtotal: "100.00",
    },
  ]);
  presupuestoGlobal = await valor<string>(
    "select id as dato from public.cotizaciones where visita_id = $1",
    [visitaGlobal],
  );
  await db.exec("reset role");
  await db.query(
    `update public.cotizaciones_erp set creada = now() - interval '10 days',
      vence = (now() at time zone 'America/Lima')::date - 1 where id = $1`,
    [presupuestoGlobal],
  );
  await db.exec(paquete);
});

after(async () => {
  await db?.close();
});

test("el paquete conserva cotizaciones previas y sólo se aplica una vez", async () => {
  assert.equal(
    await valor(
      "select name as dato from supabase_migrations.schema_migrations where version = $1",
      [versionMigracion],
    ),
    nombreMigracion,
  );
  await assert.rejects(db.exec(paquete), /Estas migraciones ya se aplicaron/);
  await db.exec("rollback");
  const { rows } = await db.query<{ migracion: string; aplicada: boolean }>(
    await readFile("supabase/diagnostico-migraciones.sql", "utf8"),
  );
  assert.equal(
    rows.find(
      (fila) => fila.migracion === `${versionMigracion}_${nombreMigracion}`,
    )?.aplicada,
    true,
  );

  await como("caja");
  const borrador = await resumen(borradorPrevio);
  assert.equal(borrador.estado, "borrador");
  assert.equal(borrador.version, 1);
  assert.equal(borrador.total, 124.2);
  assert.equal(borrador.lineas.length, 2);
  await vencer();
  assert.equal((await resumen(presupuestoGlobal)).estado, "enviada");

  await como("vendedor");
  await assert.rejects(aprobar(presupuestoGlobal), invalida);
  await assert.rejects(
    guardar(presupuestoGlobal, (await resumen(presupuestoGlobal)).revision),
    invalida,
  );
  await db.query("select public.avanzar_visita($1)", [
    { id: visitaGlobal, estado: "aprobado" },
  ]);
  assert.equal((await resumen(presupuestoGlobal)).estado, "aprobada");
  assert.equal(
    await valor(
      "select total as dato from public.cotizaciones_para_venta where visita_id = $1",
      [visitaGlobal],
    ),
    "118.00",
  );
});

test("el borrador se edita y recalcula en SQL, con reintento y detección de una revisión obsoleta", async () => {
  await como("vendedor");
  const anterior = await resumen(borradorPrevio);
  const solicitud = randomUUID();
  const lineas = [
    { ...linea, producto_id: "SERV-PT032", tipo: "servicio", precio: "59.00" },
  ];
  assert.equal(
    await guardar(borradorPrevio, anterior.revision, solicitud, lineas),
    borradorPrevio,
  );
  assert.equal(
    await guardar(borradorPrevio, anterior.revision, solicitud, lineas),
    borradorPrevio,
  );
  const editada = await resumen(borradorPrevio);
  assert.equal(editada.codigo, anterior.codigo);
  assert.equal(editada.cliente, anterior.cliente);
  assert.equal(editada.version, 1);
  assert.equal(editada.revision, anterior.revision + 1);
  assert.equal(editada.condiciones, "Pago acordado");
  assert.deepEqual([editada.subtotal, editada.igv, editada.total], [50, 9, 59]);
  assert.equal(editada.lineas.length, 1);
  assert.equal(editada.lineas[0].descripcion, "Servicio ficticio del catálogo");
  await assert.rejects(guardar(borradorPrevio, anterior.revision), {
    code: "22023",
    message: /cambió|revisión/i,
  });
  await assert.rejects(
    guardar(borradorPrevio, editada.revision, solicitud, [exonerada]),
    invalida,
  );
  await assert.rejects(
    guardar(borradorPrevio, editada.revision, randomUUID(), [
      { ...linea, descuento: "119.00" },
    ]),
    /descuento/i,
  );
  await assert.rejects(
    guardar(borradorPrevio, editada.revision, randomUUID(), [
      { ...linea, producto_id: "CAT-INEXISTENTE", tipo: "servicio" },
    ]),
    /catálogo/i,
  );
  assert.deepEqual(await resumen(borradorPrevio), editada);

  await como("admin");
  const retirada = anterior.lineas[1].id;
  assert.equal(
    await valor(
      "select count(*)::int as dato from public.cotizacion_lineas_erp where id = $1",
      [retirada],
    ),
    0,
  );
  assert.equal(
    await valor(
      "select count(*)::int as dato from public.auditoria where tabla = 'cotizacion_lineas_erp' and registro_id = $1 and operacion = 'DELETE'",
      [retirada],
    ),
    0,
  );
  assert.equal(
    await valor(
      `select actor_id as dato from public.auditoria
    where tabla = 'cotizacion_lineas_erp' and registro_id = $1 and operacion = 'UPDATE'
      and (despues->>'retirada_en') is not null`,
      [retirada],
    ),
    roles.vendedor,
  );
  await db.exec("reset role");
  assert.equal(
    await valor(
      "select retirada_en is not null as dato from public.cotizacion_lineas_erp where id = $1",
      [retirada],
    ),
    true,
  );
});

test("la versión enviada queda en el historial y una versión nueva conserva su correlativo", async () => {
  await como("vendedor");
  const id = randomUUID();
  assert.equal(await crear(id), id);
  assert.equal(await crear(id), id);
  await enviar(id);
  const original = await resumen(id);
  assert.equal(original.estado, "enviada");
  assert.ok(original.enviada_en);
  const solicitud = randomUUID();
  assert.equal(await guardar(id, original.revision, solicitud), solicitud);
  assert.equal(await guardar(id, original.revision, solicitud), solicitud);
  const historica = await resumen(id);
  const nueva = await resumen(solicitud);
  assert.equal(historica.reemplazada_por, solicitud);
  assert.equal(historica.estado, "enviada");
  assert.equal(historica.enviada_en, original.enviada_en);
  assert.deepEqual(historica.lineas, original.lineas);
  assert.equal(historica.total, original.total);
  assert.equal(nueva.codigo, original.codigo);
  assert.equal(nueva.cliente, original.cliente);
  assert.equal(nueva.origen, original.origen);
  assert.equal(nueva.version, 2);
  assert.equal(nueva.estado, "borrador");
  assert.equal(nueva.enviada_en, null);
  assert.equal(nueva.total, 59);
  await assert.rejects(guardar(id, historica.revision), invalida);
  await assert.rejects(aprobar(id), invalida);
  await assert.rejects(rechazar(id), invalida);
  await enviar(solicitud);
  await aprobar(solicitud);
  assert.equal((await resumen(solicitud)).estado, "aprobada");
});

test("las respuestas registran actor, fecha y medio o motivo y respetan los estados terminales", async () => {
  await como("vendedor");
  const id = await crear();
  await assert.rejects(aprobar(id), invalida);
  await assert.rejects(rechazar(id), invalida);
  await enviar(id);
  await assert.rejects(aprobar(id, "telegram"), invalida);
  await assert.rejects(aprobar(id, "firma", "  "), invalida);
  await assert.rejects(rechazar(id, "  "), invalida);
  const motivo = "El cliente postergó el mantenimiento";
  await rechazar(id, motivo);
  await rechazar(id, motivo);
  const rechazada = await resumen(id);
  assert.equal(rechazada.estado, "rechazada");
  assert.equal(rechazada.motivo_rechazo, motivo);
  assert.ok(rechazada.rechazada_en);
  await assert.rejects(enviar(id), invalida);
  await assert.rejects(aprobar(id), invalida);
  await assert.rejects(guardar(id, rechazada.revision), invalida);
  await como("admin");
  assert.equal(
    await valor(
      "select rechazada_por as dato from public.cotizaciones_erp where id = $1",
      [id],
    ),
    roles.vendedor,
  );

  for (const medio of ["firma", "whatsapp", "correo", "llamada"]) {
    await como("vendedor");
    const cotizacion = await crear();
    await enviar(cotizacion);
    await enviar(cotizacion);
    await como("admin");
    await aprobar(cotizacion, medio);
    await aprobar(cotizacion, medio);
    const aprobada = await resumen(cotizacion);
    assert.equal(aprobada.estado, "aprobada");
    assert.equal(aprobada.aprobada_nombre, "Cliente ficticio");
    assert.equal(aprobada.aprobada_medio, medio);
    assert.ok(aprobada.aprobada_en);
    assert.equal(
      await valor(
        "select aprobada_por as dato from public.cotizaciones_erp where id = $1",
        [cotizacion],
      ),
      roles.admin,
    );
    assert.equal(
      await valor(
        "select enviada_por as dato from public.cotizaciones_erp where id = $1",
        [cotizacion],
      ),
      roles.vendedor,
    );
    await assert.rejects(guardar(cotizacion, aprobada.revision), invalida);
    await assert.rejects(rechazar(cotizacion), invalida);
    await assert.rejects(
      aprobar(cotizacion, medio, "Otro cliente ficticio"),
      invalida,
    );
    const eventos = await db.query(
      `
      select actor_id, despues->>'estado' as estado from public.auditoria
      where tabla = 'cotizaciones_erp' and registro_id = $1 and operacion = 'UPDATE'
        and (antes->>'estado') is distinct from (despues->>'estado')
      order by estado
    `,
      [cotizacion],
    );
    assert.deepEqual(eventos.rows, [
      { actor_id: roles.admin, estado: "aprobada" },
      { actor_id: roles.vendedor, estado: "enviada" },
    ]);
  }

  const convertida = await crear();
  await enviar(convertida);
  await aprobar(convertida);
  // PT-03.5 implementará la conversión. Aquí se ejercita exclusivamente su estado terminal.
  await db.exec("reset role");
  await db.query(
    "update public.cotizaciones_erp set estado = 'convertida' where id = $1",
    [convertida],
  );
  await como("vendedor");
  await assert.rejects(
    guardar(convertida, (await resumen(convertida)).revision),
    invalida,
  );
  await assert.rejects(enviar(convertida), invalida);
  await assert.rejects(aprobar(convertida), invalida);
  await assert.rejects(rechazar(convertida), invalida);
});

test("la vigencia usa el día de Lima y la renovación conserva la versión vencida", async () => {
  await como("vendedor");
  const pasada = await crear();
  const vigente = await crear();
  await enviar(pasada);
  await enviar(vigente);
  await db.exec("reset role");
  await db.query(
    `
    update public.cotizaciones_erp set creada = now() - interval '10 days',
      enviada_en = now() - interval '9 days',
      vence = (now() at time zone 'America/Lima')::date - case when id = $1 then 1 else 0 end
    where id in ($1, $2)
  `,
    [pasada, vigente],
  );
  await como("vendedor");
  await assert.rejects(aprobar(pasada), invalida);
  await assert.rejects(rechazar(pasada), invalida);
  await como("caja");
  try {
    for (const zona of ["Pacific/Kiritimati", "Pacific/Pago_Pago"]) {
      await db.query("select set_config('TimeZone', $1, false)", [zona]);
      await vencer(pasada);
      await vencer(vigente);
      assert.equal((await resumen(pasada)).estado, "vencida");
      assert.equal((await resumen(vigente)).estado, "enviada");
    }
  } finally {
    await db.exec("reset timezone");
  }
  await como("admin");
  assert.equal(
    await valor(
      `select actor_id as dato from public.auditoria
    where tabla = 'cotizaciones_erp' and registro_id = $1 and operacion = 'UPDATE'
      and antes->>'estado' = 'enviada' and despues->>'estado' = 'vencida'`,
      [pasada],
    ),
    roles.caja,
  );
  await como("vendedor");
  await aprobar(vigente);
  assert.equal((await resumen(vigente)).estado, "aprobada");
  await assert.rejects(aprobar(pasada), invalida);
  const vencida = await resumen(pasada);
  const solicitud = randomUUID();
  assert.equal(await guardar(pasada, vencida.revision, solicitud), solicitud);
  const renovada = await resumen(solicitud);
  assert.equal(renovada.estado, "borrador");
  assert.equal(renovada.codigo, vencida.codigo);
  assert.equal(renovada.version, 2);
  assert.equal(
    renovada.vence,
    await valor(
      "select ((now() at time zone 'America/Lima')::date + 7)::text as dato",
    ),
  );
  const historica = await resumen(pasada);
  assert.equal(historica.reemplazada_por, solicitud);
  assert.equal(historica.estado, vencida.estado);
  assert.equal(historica.vence, vencida.vence);
  assert.deepEqual(historica.lineas, vencida.lineas);
});

test("los permisos controlan todas las RPC y bloquean las escrituras directas", async () => {
  await como("vendedor");
  const id = await crear();
  const snapshot = await resumen(id);
  const mutaciones = [
    () => crear(),
    () => guardar(id, snapshot.revision),
    () => enviar(id),
    () => aprobar(id),
    () => rechazar(id),
  ];
  for (const rol of ["caja", "mecanico", "admin"] as const) {
    await como(rol, "aal1");
    for (const mutar of mutaciones) await assert.rejects(mutar(), denegada);
    if (rol === "caja") {
      await vencer(id);
      assert.deepEqual(await resumen(id), snapshot);
    } else {
      await assert.rejects(vencer(id), denegada);
      assert.equal(
        await valor(
          "select count(*)::int as dato from public.resumen_cotizaciones_erp",
        ),
        0,
      );
    }
  }
  for (const rol of ["anon", "service_role"]) {
    await db.exec(`reset role; set role ${rol}`);
    for (const mutar of mutaciones) await assert.rejects(mutar(), denegada);
    await assert.rejects(vencer(id), denegada);
  }
  await como("vendedor");
  for (const sql of [
    "update public.cotizaciones_erp set estado = 'aprobada' where id = $1",
    "delete from public.cotizacion_lineas_erp where cotizacion_id = $1",
  ]) {
    await assert.rejects(db.query(sql, [id]), denegada);
  }
  assert.deepEqual(await resumen(id), snapshot);
});

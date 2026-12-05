import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

const migracion = "20261206000100_cotizaciones_erp";
const roles = {
  admin: randomUUID(),
  vendedor: randomUUID(),
  mecanico: randomUUID(),
  caja: randomUUID(),
};
const lineaLibre = {
  producto_id: null,
  tipo: null,
  descripcion: "Ajuste de prueba",
  unidad: "NIU",
  cantidad: "1.005",
  precio: "10.00",
  descuento: "0.05",
  afectacion: "gravado",
};

let db: PGlite;
let paquete: string;
let visitaAprobada: string;
let clienteActivo: string;
let clienteInactivo: string;
let ventaAnterior: string;
let historicas: {
  id: string;
  visita_id: string;
  descripcion: string;
  subtotal: string;
  igv: string;
  total: string;
}[];

async function como(rol: keyof typeof roles, aal = "aal2") {
  await db.exec("reset role; set role authenticated");
  await db.query(
    "select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
    [roles[rol], JSON.stringify({ aal })],
  );
}

async function dato<T>(sql: string, parametros: unknown[] = []) {
  const { rows } = await db.query<{ valor: T }>(sql, parametros);
  assert.equal(rows.length, 1);
  return rows[0].valor;
}

async function visitaFicticia(placa: string) {
  const vehiculo = await dato<string>(
    "select public.registrar_vehiculo($1) as valor",
    [
      {
        nombre: `Cliente ficticio ${placa}`,
        placa,
        marca: "Marca",
        modelo: "Modelo",
        kilometraje: 1000,
      },
    ],
  );
  return dato<string>("select public.ingresar_visita($1) as valor", [
    { vehiculo_id: vehiculo, kilometraje: 1000 },
  ]);
}

function avanzar(id: string, estado: string, campos: object = {}) {
  return db.query("select public.avanzar_visita($1)", [
    { id, estado, ...campos },
  ]);
}

function guardar({
  id = randomUUID(),
  visita = null,
  cliente = null,
  nombre = "Cliente ficticio de mostrador",
  vigencia = null,
  lineas = [lineaLibre],
}: {
  id?: string;
  visita?: string | null;
  cliente?: string | null;
  nombre?: string | null;
  vigencia?: number | null;
  lineas?: object[];
} = {}) {
  return dato<string>(
    "select public.crear_borrador_cotizacion_erp($1, $2, $3, $4, $5, 'Pago al contado', '30 días', $6) as valor",
    [id, visita, cliente, nombre, vigencia, lineas],
  );
}

before(async () => {
  db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  const archivos = (await readdir("supabase/migrations")).filter(
    (nombre) => nombre.endsWith(".sql") && nombre < migracion,
  );
  for (const archivo of archivos.sort()) {
    await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
  }
  for (const [rol, id] of Object.entries(roles)) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles(id,nombre,rol,debe_cambiar_password) values ($1,$2,$2,false)",
      [id, rol],
    );
  }
  await db.exec(`
    create schema supabase_migrations;
    create table supabase_migrations.schema_migrations (version text primary key, name text);
    insert into public.productos (legacy_id, nombre, categoria, marca, descripcion, unidad, tipo, activo, precio_minorista)
    values ('REP-DEMO', 'Filtro de prueba', 'Filtros', '', '', 'UND', 'almacenable', true, 11.80),
      ('SERV-DEMO', 'Inspección ficticia', 'Taller', '', '', 'SERV', 'servicio', true, 5.00),
      ('INACTIVO', 'Artículo de baja', 'Taller', '', '', 'UND', 'almacenable', false, 10.00);
  `);
  clienteInactivo = await dato<string>(
    "insert into public.clientes (nombre, activo) values ('Cliente inactivo', false) returning id as valor",
  );
  await como("vendedor");
  visitaAprobada = await visitaFicticia("DEMO01");
  clienteActivo = await dato<string>(
    "select cliente_id as valor from public.visitas where id = $1",
    [visitaAprobada],
  );
  await avanzar(visitaAprobada, "cotizado", {
    descripcion: "Trabajo existente",
    subtotal: "0.03",
  });
  await avanzar(visitaAprobada, "aprobado");
  ventaAnterior = await dato<string>(
    "select public.crear_venta_taller($1, $2) as valor",
    [
      visitaAprobada,
      [
        {
          tipo: "servicio",
          descripcion: "Servicio ficticio",
          cantidad: "1",
          precio: "0.03",
        },
      ],
    ],
  );
  await avanzar(visitaAprobada, "en_proceso", {
    instrucciones: "Revisar piezas",
    operador_id: roles.mecanico,
  });
  await avanzar(visitaAprobada, "listo");
  assert.equal(
    await dato<boolean>(
      "select (public.estado_entrega_erp($1)->>'habilitada')::boolean as valor",
      [visitaAprobada],
    ),
    false,
  );
  await dato("select public.acta_visita_erp($1) as valor", [visitaAprobada]);

  const enviada = await visitaFicticia("DEMO02");
  await avanzar(enviada, "cotizado", {
    descripcion: "Presupuesto pendiente",
    subtotal: "13.06",
  });
  const rechazada = await visitaFicticia("DEMO03");
  await avanzar(rechazada, "cotizado", {
    descripcion: "Presupuesto retirado",
    subtotal: "100",
  });
  await db.query(
    "select public.retirar_sin_trabajo($1, 'El cliente pospuso el trabajo', 1000)",
    [rechazada],
  );
  await db.exec("reset role");
  await db.query(
    "update public.cotizaciones set creada = '2026-11-28 02:00:00+00' where visita_id = $1",
    [visitaAprobada],
  );
  await db.query(
    "update public.cotizaciones set creada = '2026-11-29 02:00:00+00' where visita_id = $1",
    [enviada],
  );
  await db.query(
    "update public.cotizaciones set creada = '2026-11-30 02:00:00+00' where visita_id = $1",
    [rechazada],
  );
  historicas = (
    await db.query<(typeof historicas)[number]>(
      "select id, visita_id, descripcion, subtotal, igv, total from public.cotizaciones order by creada",
    )
  ).rows;
  paquete = await readFile(
    "supabase/aplicar-produccion-cotizaciones-erp.sql",
    "utf8",
  );
  await db.exec(paquete);
});

after(async () => {
  await db?.close();
});

test("el paquete conserva historia, importes y venta previa y rechaza una segunda aplicación", async () => {
  await db.exec("reset role");
  assert.equal(
    await dato(
      "select name as valor from supabase_migrations.schema_migrations where version = '20261206000100'",
    ),
    "cotizaciones_erp",
  );
  assert.equal(
    await dato(
      "select count(*)::int as valor from privado.cotizaciones_historicas",
    ),
    3,
  );
  await como("caja");
  const { rows } = await db.query(`
    select q.id, q.visita_id, l.descripcion, q.subtotal, q.igv, q.total,
      q.codigo, q.estado, q.version, l.cantidad, l.producto_id, l.precio_unitario,
      l.subtotal as base_linea, l.igv as igv_linea, l.total as total_linea, q.vence::text, q.vendedor_id
    from public.cotizaciones_erp q join public.cotizacion_lineas_erp l on l.cotizacion_id = q.id
    order by q.creada
  `);
  assert.deepEqual(
    rows,
    historicas.map((q, i) => ({
      ...q,
      codigo: `COT-00000${i + 1}`,
      estado: ["aprobada", "enviada", "rechazada"][i],
      version: 1,
      cantidad: "1.000",
      producto_id: null,
      precio_unitario: q.total,
      base_linea: q.subtotal,
      igv_linea: q.igv,
      total_linea: q.total,
      vence: `2026-12-0${i + 4}`,
      vendedor_id: roles.vendedor,
    })),
  );
  assert.equal(
    await dato(
      "select cotizacion_id as valor from public.ventas_taller where id = $1",
      [ventaAnterior],
    ),
    historicas[0].id,
  );
  assert.equal(
    await dato(
      "select public.acta_visita_erp($1)->'cotizacion'->>'descripcion' as valor",
      [visitaAprobada],
    ),
    historicas[0].descripcion,
  );
  assert.equal(
    await dato(
      "select (public.estado_entrega_erp($1)->>'habilitada')::boolean as valor",
      [visitaAprobada],
    ),
    false,
  );
  await como("vendedor");
  await assert.rejects(
    avanzar(visitaAprobada, "entregado", { kilometraje: 1001 }),
    /Falta cobrar/,
  );
  await db.exec("reset role");
  await assert.rejects(db.exec(paquete), /Estas migraciones ya se aplicaron/);
  await db.exec("rollback");
  const diagnostico = await db.query<{ migracion: string; aplicada: boolean }>(
    await readFile("supabase/diagnostico-migraciones.sql", "utf8"),
  );
  assert.equal(
    diagnostico.rows.find((fila) => fila.migracion === migracion)?.aplicada,
    true,
  );
});

test("el alta persiste catálogo y líneas libres, calcula y redondea los importes en SQL y es idempotente", async () => {
  await como("vendedor");
  const id = randomUUID();
  const lineas = [
    lineaLibre,
    {
      ...lineaLibre,
      producto_id: "REP-DEMO",
      tipo: "almacenable",
      descripcion: "Nombre enviado",
      unidad: "X",
      cantidad: "0.125",
      precio: "11.80",
      descuento: "0.01",
    },
    {
      ...lineaLibre,
      producto_id: "SERV-DEMO",
      tipo: "servicio",
      cantidad: "2",
      precio: "5.00",
      descuento: "0.00",
      afectacion: "exonerado",
    },
  ];
  assert.equal(await guardar({ id, lineas }), id);
  assert.equal(await guardar({ id, lineas }), id);
  await assert.rejects(
    guardar({ id, lineas, vigencia: 45 }),
    /La solicitud ya corresponde/,
  );
  const { rows } = await db.query(
    `
    select producto_id, descripcion, unidad, subtotal, igv, total
    from public.cotizacion_lineas_erp where cotizacion_id = $1 order by orden
  `,
    [id],
  );
  assert.deepEqual(rows, [
    {
      producto_id: null,
      descripcion: lineaLibre.descripcion,
      unidad: "NIU",
      subtotal: "8.47",
      igv: "1.53",
      total: "10.00",
    },
    {
      producto_id: "REP-DEMO",
      descripcion: "Filtro de prueba",
      unidad: "UND",
      subtotal: "1.25",
      igv: "0.22",
      total: "1.47",
    },
    {
      producto_id: "SERV-DEMO",
      descripcion: "Inspección ficticia",
      unidad: "SERV",
      subtotal: "10.00",
      igv: "0.00",
      total: "10.00",
    },
  ]);
  const { rows: cabecera } = await db.query(
    `
    select codigo, version, origen, estado, cliente, subtotal, igv, total, condiciones, garantia,
      vence - (creada at time zone 'America/Lima')::date as dias
    from public.resumen_cotizaciones_erp where id = $1
  `,
    [id],
  );
  assert.deepEqual(cabecera, [
    {
      codigo: "COT-000004",
      version: 1,
      origen: "mostrador",
      estado: "borrador",
      cliente: "Cliente ficticio de mostrador",
      subtotal: "19.72",
      igv: "1.75",
      total: "21.47",
      condiciones: "Pago al contado",
      garantia: "30 días",
      dias: 7,
    },
  ]);
  assert.deepEqual(
    await dato<number[]>(
      "select jsonb_path_query_array(lineas, '$[*].total') as valor from public.resumen_cotizaciones_erp where id = $1",
      [id],
    ),
    [10, 1.47, 10],
  );
  const vinculada = await guardar({
    cliente: clienteActivo,
    nombre: null,
    vigencia: 30,
  });
  assert.equal(
    await dato(
      "select cliente_id as valor from public.cotizaciones_erp where id = $1",
      [vinculada],
    ),
    clienteActivo,
  );
  assert.equal(
    await dato(
      "select vence - (creada at time zone 'America/Lima')::date as valor from public.cotizaciones_erp where id = $1",
      [vinculada],
    ),
    30,
  );
  await como("admin");
  assert.equal(
    await dato(
      "select count(*)::int as valor from public.auditoria where tabla = 'cotizaciones_erp' and operacion = 'INSERT' and registro_id = $1 and actor_id = $2",
      [id, roles.vendedor],
    ),
    1,
  );
  assert.equal(
    await dato(
      `select count(*)::int as valor from public.auditoria
    where tabla = 'cotizacion_lineas_erp' and operacion = 'INSERT' and despues->>'cotizacion_id' = $1 and actor_id = $2`,
      [id, roles.vendedor],
    ),
    3,
  );
});

test("las reglas SQL rechazan datos inválidos y revierten el alta completa", async () => {
  await como("vendedor");
  const id = randomUUID();
  const invalido = (mensaje: RegExp) => ({ code: "22023", message: mensaje });
  await assert.rejects(guardar({ lineas: [] }), invalido(/entre 1 y 100/));
  await assert.rejects(guardar({ vigencia: 366 }), invalido(/vigencia/));
  await assert.rejects(
    guardar({ nombre: null, cliente: clienteInactivo }),
    invalido(/cliente activo/),
  );
  await assert.rejects(
    guardar({ nombre: null, visita: visitaAprobada }),
    invalido(/visita debe estar ingresada/),
  );
  await assert.rejects(
    guardar({ visita: visitaAprobada }),
    invalido(/Selecciona un cliente/),
  );
  await assert.rejects(
    guardar({ lineas: [{ ...lineaLibre, cantidad: "0" }] }),
    invalido(/cantidad.+mayor que cero/),
  );
  await assert.rejects(
    guardar({ lineas: [{ ...lineaLibre, precio: "1.234" }] }),
    invalido(/Revisa la descripción/),
  );
  await assert.rejects(
    guardar({ lineas: [{ ...lineaLibre, descripcion: "\n\t" }] }),
    invalido(/Revisa la descripción/),
  );
  await assert.rejects(
    guardar({
      lineas: [
        { ...lineaLibre, producto_id: "SERV-DEMO", tipo: "almacenable" },
      ],
    }),
    invalido(/ya no está disponible/),
  );
  await assert.rejects(
    guardar({
      lineas: [{ ...lineaLibre, producto_id: "INACTIVO", tipo: "almacenable" }],
    }),
    invalido(/ya no está disponible/),
  );
  await assert.rejects(
    guardar({ id, lineas: [lineaLibre, { ...lineaLibre, descuento: "11" }] }),
    invalido(/descuento no puede superar/),
  );
  await assert.rejects(
    guardar({
      id,
      lineas: [{ ...lineaLibre, cantidad: "2", precio: "9999999999.99" }],
    }),
    invalido(/total de la línea.+fuera de rango/),
  );
  const lineaGrande = { ...lineaLibre, cantidad: "1", precio: "9999999999.99" };
  await assert.rejects(
    guardar({ id, lineas: [lineaGrande, lineaGrande] }),
    invalido(/total de la cotización.+fuera de rango/),
  );
  assert.equal(
    await dato(
      "select count(*)::int as valor from public.cotizaciones_erp where id = $1",
      [id],
    ),
    0,
  );
  assert.equal(
    await dato(
      "select count(*)::int as valor from public.cotizacion_lineas_erp where cotizacion_id = $1",
      [id],
    ),
    0,
  );
  assert.equal(await guardar({ id }), id);
});

test("el borrador toma cliente y vehículo de la visita y el presupuesto de taller sigue operativo", async () => {
  await como("vendedor");
  const visita = await visitaFicticia("DEMO04");
  const id = await guardar({ visita, nombre: null });
  assert.equal(
    await dato(
      `select q.origen = 'taller' and q.cliente_id = v.cliente_id and q.vehiculo_id = v.vehiculo_id
    and v.estado = 'ingresado' as valor from public.cotizaciones_erp q join public.visitas v on v.id = q.visita_id where q.id = $1`,
      [id],
    ),
    true,
  );
  assert.equal(
    await dato(
      "select count(*)::int as valor from public.cotizaciones where visita_id = $1",
      [visita],
    ),
    0,
  );
  await avanzar(visita, "cotizado", {
    descripcion: "Presupuesto de taller",
    subtotal: "100.00",
  });
  await avanzar(visita, "aprobado");
  assert.equal(
    await dato(
      "select total as valor from public.cotizaciones_para_venta where visita_id = $1",
      [visita],
    ),
    "118.00",
  );
  await db.query(
    "select public.editar_cotizacion($1, 'Presupuesto corregido', 123.45)",
    [visita],
  );
  assert.equal(
    await dato(
      "select total as valor from public.cotizaciones where visita_id = $1",
      [visita],
    ),
    "145.67",
  );
  await db.query(
    "select public.retirar_sin_trabajo($1, 'El cliente solicita el retiro', 1000)",
    [visita],
  );
  assert.equal(
    await dato(
      "select estado as valor from public.cotizaciones_erp where visita_id = $1 and presupuesto_global",
      [visita],
    ),
    "rechazada",
  );
  assert.equal(
    await dato(
      "select estado as valor from public.cotizaciones_erp where id = $1",
      [id],
    ),
    "borrador",
  );
  assert.equal(
    await dato(
      "select count(*)::int as valor from public.actas where visita_id = $1 and tipo = 'salida'",
      [visita],
    ),
    1,
  );
});

test("RLS y permisos mantienen la lectura comercial y concentran la escritura en RPC", async () => {
  const accesoDenegado = { code: "42501", message: /Acceso denegado/ };
  for (const rol of ["mecanico", "caja"] as const) {
    await como(rol);
    await assert.rejects(guardar(), accesoDenegado);
    const cantidad = await dato<number>(
      "select count(*)::int as valor from public.resumen_cotizaciones_erp",
    );
    assert.equal(cantidad > 0, rol === "caja");
    assert.equal(
      (await dato<number>(
        "select count(*)::int as valor from public.cotizacion_lineas_erp",
      )) > 0,
      rol === "caja",
    );
  }
  await como("admin", "aal1");
  await assert.rejects(guardar(), accesoDenegado);
  assert.equal(
    await dato("select count(*)::int as valor from public.cotizaciones_erp"),
    0,
  );
  await como("vendedor");
  for (const sql of [
    "update public.cotizaciones_erp set estado = 'aprobada'",
    "delete from public.cotizacion_lineas_erp",
    "select * from privado.cotizaciones_historicas",
  ]) {
    await assert.rejects(db.query(sql), { code: "42501" });
  }
  await assert.rejects(
    db.query("update public.cotizaciones set subtotal = 0"),
    { code: "55000" },
  );
  for (const rol of ["anon", "service_role"]) {
    await db.exec(`reset role; set role ${rol}`);
    await assert.rejects(guardar(), { code: "42501" });
  }
  await db.exec("reset role");
});

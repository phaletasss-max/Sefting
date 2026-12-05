import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

const version = "20261206000300";
const vendedor = randomUUID();
const historico = randomUUID();
const ajeno = randomUUID();
const caja = randomUUID();
const mecanico = randomUUID();
const admin = randomUUID();
const nombres = {
  vendedor: "Vendedor de prueba",
  historico: "Vendedora histórica de prueba",
  ajeno: "Vendedor sin cotizaciones",
};
const perfiles = [
  [vendedor, nombres.vendedor, "vendedor"],
  [historico, nombres.historico, "vendedor"],
  [ajeno, nombres.ajeno, "vendedor"],
  [caja, "Caja de prueba", "caja"],
  [mecanico, "Mecánico de prueba", "mecanico"],
  [admin, "Administración de prueba", "admin"],
];
const gravada = {
  cantidad: "1.005",
  precio: "10.00",
  descuento: "0.05",
  afectacion: "gravado",
};
const lineas = [
  gravada,
  { ...gravada, cantidad: "0.125", precio: "11.80", descuento: "0.01" },
  {
    ...gravada,
    cantidad: "2",
    precio: "5.00",
    descuento: "0",
    afectacion: "exonerado",
  },
];
const esperados = [
  { subtotal: 8.47, igv: 1.53, total: 10 },
  { subtotal: 1.25, igv: 0.22, total: 1.47 },
  { subtotal: 10, igv: 0, total: 10 },
];
const totales = { subtotal: 19.72, igv: 1.75, total: 21.47 };
const denegado = { code: "42501" };
type Importes = { subtotal: number; igv: number; total: number };
type VistaPrevia = {
  lineas: (Importes | { error: string } | null)[];
  totales: Importes | null;
  error: string | null;
};

let db: PGlite;
let paquete: string;
let cotizacionHistorica: string;
let fechas: { hoy: string; limite: string; fuera: string; anterior: string };

async function como(id: string, aal = "aal2") {
  await db.exec("reset role; set role authenticated");
  await db.query(
    "select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)",
    [id, JSON.stringify({ aal })],
  );
}

async function dato<T>(sql: string, parametros: unknown[] = []) {
  const { rows } = await db.query<{ valor: T }>(sql, parametros);
  assert.equal(rows.length, 1);
  return rows[0].valor;
}

function previsualizar(l: unknown = lineas) {
  return dato<VistaPrevia>(
    "select public.previsualizar_cotizacion_erp($1::jsonb) as valor",
    [JSON.stringify(l)],
  );
}

function guardar(vigencia = 7) {
  return dato<string>(
    "select public.crear_cotizacion($1, null, null, 'Mostrador ficticio', $2, '', '', $3) as valor",
    [
      randomUUID(),
      vigencia,
      lineas.map((l, i) => ({
        ...l,
        producto_id: null,
        tipo: null,
        descripcion: `Línea de prueba ${i + 1}`,
        unidad: "NIU",
      })),
    ],
  );
}

async function enviar(id: string) {
  await db.query("select public.enviar_cotizacion($1)", [id]);
  return id;
}

async function registros() {
  return dato<Record<string, number>>(`select jsonb_build_object(
    'cotizaciones', (select count(*) from public.cotizaciones_erp),
    'lineas', (select count(*) from public.cotizacion_lineas_erp),
    'auditoria', (select count(*) from public.auditoria)
  ) as valor`);
}

before(async () => {
  db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  const archivos = (await readdir("supabase/migrations"))
    .filter((nombre) => nombre.endsWith(".sql") && nombre < version)
    .sort();
  for (const archivo of archivos) {
    await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
  }
  await db.exec(`create schema supabase_migrations;
    create table supabase_migrations.schema_migrations(version text primary key, name text);`);
  for (const [id, nombre, rol] of perfiles) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles(id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
      [id, nombre, rol],
    );
  }
  await como(historico);
  cotizacionHistorica = await guardar();
  await db.exec("reset role");
  await db.query("update public.perfiles set activo = false where id = $1", [
    historico,
  ]);
  fechas =
    await dato(`select jsonb_build_object('hoy', d.hoy, 'limite', d.hoy + 3, 'fuera', d.hoy + 4, 'anterior', d.hoy - 1) as valor
    from (select (now() at time zone 'America/Lima')::date as hoy) d`);
  paquete = await readFile(
    "supabase/aplicar-produccion-cotizaciones-pantalla.sql",
    "utf8",
  );
  await db.exec(paquete);
});

after(async () => {
  await db?.close();
});

test("el paquete de pantalla conserva las cotizaciones previas, registra la migración y rechaza la segunda aplicación", async () => {
  await db.exec("reset role");
  assert.equal(
    await dato(
      "select name as valor from supabase_migrations.schema_migrations where version = $1",
      [version],
    ),
    "cotizaciones_pantalla",
  );
  const sql = await readFile("supabase/diagnostico-migraciones.sql", "utf8");
  const resultado = await db.query<{ migracion: string; aplicada: boolean }>(
    sql,
  );
  assert.equal(
    resultado.rows.find(
      (fila) => fila.migracion === version + "_cotizaciones_pantalla",
    )?.aplicada,
    true,
  );
  await assert.rejects(db.exec(paquete), /Estas migraciones ya se aplicaron/);
  await db.exec("rollback");
  await como(caja);
  assert.deepEqual(
    await dato(
      `select jsonb_build_object('totales', jsonb_build_object('subtotal', subtotal, 'igv', igv, 'total', total),
    'vendedor', vendedor_id, 'por_vencer', por_vencer, 'estado', estado) as valor
    from public.resumen_cotizaciones_erp where id = $1`,
      [cotizacionHistorica],
    ),
    {
      totales,
      vendedor: historico,
      por_vencer: false,
      estado: "borrador",
    },
  );
});

test("los importes en vivo redondean igual que el guardado y dejan intactas las tablas y la auditoría", async () => {
  await como(admin);
  const antes = await registros();
  const resultado = await previsualizar();
  assert.deepEqual(resultado, { lineas: esperados, totales, error: null });
  assert.deepEqual(await registros(), antes);
  await como(vendedor);
  const id = await guardar();
  const guardada = await dato<{
    subtotal: number;
    igv: number;
    total: number;
    lineas: Importes[];
  }>(
    "select to_jsonb(q) as valor from public.resumen_cotizaciones_erp q where id = $1",
    [id],
  );
  const { subtotal, igv, total } = guardada;
  assert.deepEqual({ subtotal, igv, total }, resultado.totales);
  assert.deepEqual(
    guardada.lineas.map(({ subtotal, igv, total }) => ({
      subtotal,
      igv,
      total,
    })),
    resultado.lineas,
  );
});

test("la vista previa conserva posiciones y calcula las líneas válidas aunque falten datos o haya un descuento inválido", async () => {
  await como(vendedor);
  const resultado = await previsualizar([
    null,
    gravada,
    { ...gravada, descuento: "11" },
  ]);
  assert.equal(resultado.lineas[0], null);
  assert.deepEqual(resultado.lineas[1], esperados[0]);
  assert.match((resultado.lineas[2] as { error: string }).error, /descuento/i);
  assert.equal(resultado.totales, null);
  const cantidadInvalida = await previsualizar([{ ...gravada, cantidad: "0" }]);
  assert.match(
    (cantidadInvalida.lineas[0] as { error: string }).error,
    /cantidad/i,
  );
  const grande = {
    ...gravada,
    cantidad: "1",
    precio: "9999999999.99",
    descuento: "0",
  };
  const desborde = await previsualizar([grande, grande]);
  assert.equal(desborde.totales, null);
  assert.match(desborde.error ?? "", /total.+fuera de rango/i);
  for (const invalida of [null, {}, [], Array(101).fill(null)]) {
    await assert.rejects(previsualizar(invalida), { code: "22023" });
  }
});

test("por vencer incluye desde hoy hasta tres días en Lima y excluye versiones reemplazadas y estados terminales", async () => {
  await como(vendedor);
  const hoy = await enviar(await guardar());
  const limite = await enviar(await guardar());
  const fuera = await enviar(await guardar());
  const anterior = await enviar(await guardar());
  const aprobada = await enviar(await guardar(1));
  await db.query(
    "select public.aprobar_cotizacion($1,'Cliente ficticio','firma')",
    [aprobada],
  );
  const reemplazada = await enviar(await guardar(1));
  const nueva = randomUUID();
  const revision = await dato<number>(
    "select revision as valor from public.cotizaciones_erp where id = $1",
    [reemplazada],
  );
  await db.query("select public.guardar_borrador($1,$2,$3,1,'','',$4)", [
    reemplazada,
    nueva,
    revision,
    [
      {
        ...gravada,
        producto_id: null,
        tipo: null,
        descripcion: "Detalle ficticio revisado",
        unidad: "NIU",
      },
    ],
  ]);
  await db.exec("reset role");
  for (const [id, vence] of [
    [hoy, fechas.hoy],
    [limite, fechas.limite],
    [fuera, fechas.fuera],
    [anterior, fechas.anterior],
  ]) {
    await db.query(
      "update public.cotizaciones_erp set vence = $1 where id = $2",
      [vence, id],
    );
  }
  await como(caja);
  const { rows } = await db.query<{ id: string }>(
    "select id from public.resumen_cotizaciones_erp where por_vencer and vendedor_id = $1 order by vence",
    [vendedor],
  );
  assert.deepEqual(
    rows.map((fila) => fila.id),
    [hoy, limite],
  );
});

test("los vendedores del filtro conservan históricos y la lectura y vista previa respetan los roles", async () => {
  await como(caja);
  const { rows } = await db.query<{ id: string; nombre: string }>(
    "select id, nombre from public.vendedores_cotizaciones_erp() order by nombre",
  );
  assert.deepEqual(rows, [
    { id: vendedor, nombre: nombres.vendedor },
    { id: historico, nombre: nombres.historico },
  ]);
  await assert.rejects(previsualizar(), denegado);
  await como(mecanico);
  await assert.rejects(
    db.query("select * from public.vendedores_cotizaciones_erp()"),
    denegado,
  );
  await assert.rejects(previsualizar(), denegado);
  await como(admin, "aal1");
  await assert.rejects(previsualizar(), denegado);
  await db.exec("reset role; set role anon");
  await assert.rejects(previsualizar(), denegado);
});

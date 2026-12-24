import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("los paquetes de inventario y taller se aplican en secuencia y actualizan el diagnóstico", async () => {
  const supabase = new URL("../supabase/", import.meta.url);
  const migraciones = new URL("migrations/", supabase);
  const archivos = readdirSync(migraciones)
    .filter((nombre) => nombre.endsWith(".sql"))
    .sort();
  const paquetes = [
    { nombre: "inventario-valorizado", hasta: "20261207011400" },
    { nombre: "ordenes-taller", hasta: "20261207021000" },
    { nombre: "evidencias-vehiculos", hasta: "20261207030900" },
    { nombre: "regimen-compras", hasta: "20261207040800" },
    { nombre: "configuracion", hasta: "20261207050400" },
    { nombre: "cancelacion-ot", hasta: "20261207050500" },
    { nombre: "convertir-cotizacion", hasta: "20261207060000" },
    { nombre: "caja-bancos", hasta: "20261207070300" },
    { nombre: "cobros", hasta: "20261207080500" },
    { nombre: "reservas", hasta: "20261207090200" },
    { nombre: "permisos", hasta: "20261207100300" },
    { nombre: "lecturas-conteo", hasta: "20261207100400" },
    { nombre: "configuracion-ubicaciones", hasta: "20261207100500" },
    { nombre: "reportes-ventas-gerencia", hasta: "20261207100600" },
    { nombre: "reportes-cxp", hasta: "20261207100700" },
    { nombre: "reportes-inventario-gerencia", hasta: "20261207100800" },
    { nombre: "reportes-ventas-mecanicos", hasta: "20261207100900" },
    { nombre: "recepcion-parcial-compras", hasta: "20261207101000" },
    { nombre: "devoluciones-proveedor", hasta: "20261207101100" },
    { nombre: "conciliacion-cxp-dashboard", hasta: "20261207101200" },
    { nombre: "solicitudes-devolucion-parcial", hasta: "20261207101300" },
    { nombre: "nucleo-devolucion-parcial", hasta: "20261207101400" },
    { nombre: "devolucion-parcial-cxc", hasta: "20261207101500" },
    { nombre: "devolucion-parcial-reportes", hasta: "20261207101600" },
    { nombre: "devolucion-parcial-cobros-costos", hasta: "20261207101700" },
    { nombre: "fase-comercial-devoluciones", hasta: "20261207101800" },
    { nombre: "devoluciones-parciales-sucesivas", hasta: "20261207101900" },
    { nombre: "autorizacion-descuentos-cotizacion", hasta: "20261207102000" },
    { nombre: "bandeja-descuentos", hasta: "20261207102100" },
    { nombre: "borradores-adicionales-ot", hasta: "20261207102200" },
    { nombre: "historial-recepciones-parciales", hasta: "20261207102300" },
    { nombre: "descuento-auditoria-venta", hasta: "20261207102400" },
    { nombre: "aprobacion-adicionales-ot", hasta: "20261207102500" },
    { nombre: "alcance-consolidado-ot", hasta: "20261207102600" },
    { nombre: "conversion-adicionales-servicios", hasta: "20261207102700" },
    { nombre: "conversion-adicionales-repuestos", hasta: "20261207102800" },
    { nombre: "enlaces-aprobacion-cliente", hasta: "20261207102900" },
    { nombre: "plantillas-mensaje", hasta: "20261207103000" },
    { nombre: "portal-cliente", hasta: "20261207103200" },
    { nombre: "mensajes-recordatorios", hasta: "20261207103400" },
    { nombre: "portal-documentos", hasta: "20261207103500" },
    { nombre: "operaciones-sin-conexion", hasta: "20261207103600" },
    { nombre: "fotos-avance-mecanico", hasta: "20261207103700" },
    { nombre: "condicion-pago", hasta: "20261207103800" },
    { nombre: "cuentas-verificacion", hasta: "20261207103900" },
    { nombre: "correcciones-inventario", hasta: "20261208210300" },
    { nombre: "trazabilidad-mensajes", hasta: "20261210102500" },
    { nombre: "estado-propuestas-devolucion", hasta: "20261210164500" },
    { nombre: "registros-inventario-revision", hasta: "20261210170000" },
    { nombre: "archivo-fiscal-privado", hasta: "20261210172000" },
    { nombre: "consulta-pendientes-fiscales", hasta: "20261210174000" },
    { nombre: "devolucion-recepcion-parcial", hasta: "20261210180000" },
    { nombre: "conciliacion-creditos-proveedor", hasta: "20261210182000" },
    { nombre: "revision-ejecucion-ot", hasta: "20261211150000" },
    { nombre: "cierre-revision-ejecucion-ot", hasta: "20261211152000" },
    { nombre: "detalle-entrega-inmutable", hasta: "20261211154000" },
    { nombre: "correo-cotizacion", hasta: "20261211160000" },
    { nombre: "cierre-acumulado-devolucion", hasta: "20261211162000" },
    { nombre: "trazabilidad-devolucion-taller", hasta: "20261211164000" },
    { nombre: "devolucion-taller-consolidado", hasta: "20261211170000" },
    { nombre: "devoluciones-sucesivas-taller", hasta: "20261211172000" },
    { nombre: "devolucion-taller-multi-origen", hasta: "20261211174000" },
    { nombre: "reembolso-parcial-banco", hasta: "20261211180000" },
    { nombre: "snapshot-firma-acta", hasta: "20261211182000" },
    { nombre: "archivo-version-firma-acta", hasta: "20261211184000" },
    { nombre: "vistas-seguras-invocador", hasta: "20261214190000" },
    { nombre: "lectura-agrupada-archivos-firma", hasta: "20261214200000" },
    { nombre: "recepcion-preliminar", hasta: "20261216120000" },
    { nombre: "presentacion-firma-acta", hasta: "20261216130000" },
    { nombre: "interruptores-operativos", hasta: "20261218100000" },
    { nombre: "comunicacion-baja", hasta: "20261218110000" },
    { nombre: "bajas-pendientes-servicio", hasta: "20261218120000" },
    { nombre: "nota-credito-parcial", hasta: "20261218130000" },
    { nombre: "limpieza-intentos-enlace", hasta: "20261218140000" },
    { nombre: "correo-comprobante", hasta: "20261218150000" },
    { nombre: "emision-manual", hasta: "20261219100000" },
    { nombre: "cuentas-y-facturar", hasta: "20261220110000" },
    { nombre: "contabilidad", hasta: "20261223120000" },
    { nombre: "reportes-programados", hasta: "20261223130000" },
    { nombre: "correo-documentos", hasta: "20261224100000" },
  ];
  const base = "20261206000400";
  const diagnostico = readFileSync(
    new URL("diagnostico-migraciones.sql", supabase),
    "utf8",
  );
  const verificadas = archivos
    .filter((nombre) => nombre.slice(0, 14) <= paquetes.at(-1)!.hasta)
    .map((nombre) => nombre.slice(0, -4));
  const db = new PGlite();
  const verificarDiagnostico = async (hasta: string) => {
    const { rows } = await db.query<{ migracion: string; aplicada: boolean }>(
      diagnostico,
    );
    assert.deepEqual(
      rows.filter(
        (fila) => fila.migracion.slice(0, 14) <= paquetes.at(-1)!.hasta,
      ),
      verificadas.map((migracion) => ({
        migracion,
        aplicada: migracion.slice(0, 14) <= hasta,
      })),
    );
  };
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema supabase_migrations;
      create table supabase_migrations.schema_migrations (version text primary key, name text);
    `);
    await createAuthFixture(db);
    for (const nombre of archivos.filter((fila) => fila.slice(0, 14) <= base)) {
      await db.exec(readFileSync(new URL(nombre, migraciones), "utf8"));
    }
    await verificarDiagnostico(base);

    const leer = (nombre: string) =>
      readFileSync(
        new URL(`aplicar-produccion-${nombre}.sql`, supabase),
        "utf8",
      );
    for (const [i, { nombre, hasta }] of paquetes.entries()) {
      // Ningún paquete posterior se aplica antes que este: el orden es obligatorio.
      for (const posterior of paquetes.slice(i + 1)) {
        await assert.rejects(
          db.exec(leer(posterior.nombre)),
          /Falta una migración anterior/,
          `${posterior.nombre} no debe aplicarse antes de ${nombre}`,
        );
        await db.exec("rollback");
      }
      const sql = leer(nombre);
      await db.exec(sql);
      await assert.rejects(db.exec(sql), /Estas migraciones ya se aplicaron/);
      await db.exec("rollback");
      await verificarDiagnostico(hasta);
      const historial = await db.query<{ migracion: string }>(`
        select version || '_' || name as migracion
        from supabase_migrations.schema_migrations order by version
      `);
      assert.deepEqual(
        historial.rows.map((fila) => fila.migracion),
        verificadas.filter((fila) => {
          const version = fila.slice(0, 14);
          return version > base && version <= hasta;
        }),
      );
    }
  } finally {
    await db.close();
  }
});

test("el primer paquete pendiente se niega mientras quede la línea abandonada sin reconciliar", async () => {
  const supabase = new URL("../supabase/", import.meta.url);
  const migraciones = new URL("migrations/", supabase);
  const base = readdirSync(migraciones)
    .filter(
      (nombre) =>
        nombre.endsWith(".sql") && nombre.slice(0, 14) <= "20261203002300",
    )
    .sort();
  const paquete = readFileSync(
    new URL("aplicar-produccion-actas-danos.sql", supabase),
    "utf8",
  );
  const preparar = async () => {
    const db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema supabase_migrations;
      create table supabase_migrations.schema_migrations (version text primary key, name text);
    `);
    await createAuthFixture(db);
    for (const nombre of base) {
      await db.exec(readFileSync(new URL(nombre, migraciones), "utf8"));
    }
    return db;
  };
  // Con un objeto que solo deja la línea abandonada (la reconciliación lo borra), no se aplica.
  const conAbandonada = await preparar();
  try {
    await conAbandonada.exec(
      "create view public.materiales_orden as select 1 as x",
    );
    await assert.rejects(
      conAbandonada.exec(paquete),
      /reconciliación de la línea abandonada/,
    );
  } finally {
    await conAbandonada.close();
  }
  // Sin la línea abandonada, se aplica.
  const limpia = await preparar();
  try {
    await limpia.exec(paquete);
    const r = await limpia.query<{ ok: boolean }>(
      "select to_regprocedure('privado.validar_danos_acta(jsonb)') is not null as ok",
    );
    assert.equal(r.rows[0].ok, true);
  } finally {
    await limpia.close();
  }
});

// Independiente de la ejecución SQL: detecta truncados, duplicaciones y diferencias
// entre migración fuente y el cuerpo del paquete antes de abrir una base.
test("los paquetes recientes contienen exactamente las migraciones fuente en orden", () => {
  const supabase = new URL("../supabase/", import.meta.url);
  const migraciones = new URL("migrations/", supabase);
  const archivos = readdirSync(migraciones)
    .filter((n) => n.endsWith(".sql"))
    .sort();
  const nombres = readdirSync(supabase).filter((n) =>
    /^aplicar-produccion-.*\.sql$/.test(n),
  );
  const cubiertas = new Map<string, string>();
  const separador =
    "-- ---------------------------------------------------------------------\n";
  const inicio = separador + "-- ";
  const fin = separador + "-- Registro en el historial";
  for (const nombre of nombres) {
    const sql = readFileSync(new URL(nombre, supabase), "utf8");
    const secciones = [
      ...sql.matchAll(
        /^-- ---------------------------------------------------------------------\n-- (\d{14}_[^\n]+\.sql)\n-- ---------------------------------------------------------------------\n\n/gm,
      ),
    ];
    for (const [i, seccion] of secciones.entries()) {
      const archivo = seccion[1];
      if (archivo.slice(0, 14) < "20261210102500") continue;
      assert.ok(archivos.includes(archivo), "Fuente inexistente: " + archivo);
      assert.equal(
        cubiertas.has(archivo),
        false,
        "Migración repetida en paquetes: " + archivo,
      );
      cubiertas.set(archivo, nombre);
      const pos = seccion.index + seccion[0].length;
      const limite = secciones[i + 1]?.index ?? sql.indexOf(fin, pos);
      assert.ok(limite >= pos, "Falta final del cuerpo: " + archivo);
      assert.ok(sql.slice(seccion.index, pos).startsWith(inicio));
      assert.equal(
        sql.slice(pos, limite).trimEnd(),
        readFileSync(new URL(archivo, migraciones), "utf8").trimEnd(),
        "Cuerpo distinto: " + archivo,
      );
    }
  }
  assert.deepEqual(
    [...cubiertas.keys()].sort(),
    archivos.filter((n) => n.slice(0, 14) >= "20261210102500"),
    "Faltan paquetes recientes",
  );
});

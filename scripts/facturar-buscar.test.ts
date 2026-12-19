import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import { numeroVenta } from "../src/lib/sistema/ventas.ts";
import { palabrasBusqueda } from "../src/lib/sistema/busqueda.ts";
import { posibleDetraccion } from "../src/lib/sistema/cpe/reglas.ts";

const v = (n: number) => `00000000-0000-4000-8000-0000000146a${n}`;

test("PT-14.6: la detracción se avisa en facturas de servicio de más de S/ 700", () => {
  const servicio = [{ tipo: "servicio" }, { tipo: "repuesto" }];
  assert.equal(posibleDetraccion("factura", 700, servicio), null);
  assert.equal(posibleDetraccion("factura", 1180, servicio), 142);
  assert.equal(posibleDetraccion("boleta", 1180, servicio), null);
  assert.equal(
    posibleDetraccion("factura", 1180, [{ tipo: "repuesto" }]),
    null,
  );
});

test("PT-14.6: la búsqueda ignora tildes, mayúsculas y comodines", () => {
  assert.deepEqual(palabrasBusqueda("  Pérez  ABC-123 "), ["perez", "abc-123"]);
  assert.deepEqual(palabrasBusqueda("100%_\\"), ["100"]);
  assert.equal(numeroVenta(7), "NV01-000007");
});

test("PT-14.6: deshacer un registro devuelve la venta a General y libera el número", async () => {
  const { db, usar } = await baseErp();
  const uno = async (sql: string, p: unknown[] = []) =>
    Object.values((await db.query<Record<string, unknown>>(sql, p)).rows[0])[0];
  const hoy = String(
    await uno("select to_char(now() at time zone 'America/Lima','YYYY-MM-DD')"),
  );
  const facturar = async (venta: string, serie: string, numero: number) => {
    await uno(
      "select public.preparar_emision_manual_erp($1,'boleta','Cliente','00000000','')",
      [venta],
    );
    await uno("select public.registrar_emision_manual_erp($1,$2,$3,$4)", [
      venta,
      serie,
      numero,
      hoy,
    ]);
  };
  const deshacer = (venta: string, motivo = "Fue una prueba") =>
    uno("select public.deshacer_registro_manual_erp($1,$2)", [venta, motivo]);
  const series = async () =>
    (await uno("select public.numeracion_manual_erp('boleta')")) as unknown[];
  const situacion = (venta: string) =>
    uno("select situacion from public.ventas_demo_ruc_erp where id=$1", [
      venta,
    ]);
  try {
    for (const [n, cliente] of [
      [1, "José Pérez"],
      [2, "Muñoz SAC"],
      [3, "Otro"],
    ] as const)
      await db.exec(`
        insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada,registrada_por,solicitud_mostrador)
          values ('${v(n)}','${cliente}',null,100,18,now(),'${usuariosPrueba.admin}','[]');
        insert into public.ventas_taller_cobros(id,venta_id,importe,medio,registrado_por)
          values (gen_random_uuid(),'${v(n)}',118,'tarjeta','${usuariosPrueba.admin}');`);
    await usar("admin");
    assert.equal(await situacion(v(1)), "interno");
    assert.deepEqual(await series(), [
      { serie: "EB01", siguiente: 1 },
      { serie: "B001", siguiente: 1 },
    ]);
    await facturar(v(1), "EB01", 1);
    assert.equal(await situacion(v(1)), "emitido");
    assert.deepEqual((await series())[0], { serie: "EB01", siguiente: 2 });

    await usar("caja");
    await assert.rejects(deshacer(v(1)), /Acceso denegado/);
    await usar("admin");
    await assert.rejects(deshacer(v(1), ""), /motivo/);
    await assert.rejects(deshacer(v(2)), /registrado a mano/);
    await deshacer(v(1));
    assert.equal(await situacion(v(1)), "interno");
    const d = (await uno("select public.declaracion_mensual_erp($1)", [
      hoy.slice(0, 7),
    ])) as { declaracion: { total: number }; general: { cantidad: number } };
    assert.equal(Number(d.declaracion.total), 0);
    assert.equal(d.general.cantidad, 3);
    assert.deepEqual((await series())[0], { serie: "EB01", siguiente: 1 });
    assert.equal(
      await uno(
        "select antes->>'serie' from public.auditoria where tabla='cpe_ventas_erp' and operacion='DELETE'",
      ),
      "EB01",
    );

    // Se puede volver a facturar, y con nota de crédito ya no se deshace.
    await facturar(v(1), "EB01", 1);
    await uno(
      "select public.registrar_nota_credito_manual_erp($1,'01','Anulación','EB01',1,$2)",
      [v(1), hoy],
    );
    await assert.rejects(deshacer(v(1)), /nota de crédito/);
    assert.equal(await situacion(v(1)), "anulado");
    // La nota usa la misma serie, pero no adelanta el número de las boletas.
    assert.deepEqual((await series())[0], { serie: "EB01", siguiente: 2 });

    const buscar = async (texto: string) =>
      (
        await db.query<{ cliente: string }>(
          "select cliente from public.ventas_demo_ruc_erp where busqueda ilike $1",
          ["%" + palabrasBusqueda(texto)[0] + "%"],
        )
      ).rows.map((r) => r.cliente);
    assert.deepEqual(await buscar("PEREZ"), ["José Pérez"]);
    assert.deepEqual(await buscar("muñoz"), ["Muñoz SAC"]);
    assert.deepEqual(await buscar("nv01-000003"), ["Otro"]);

    // Ninguna función ni vista conserva el formato anterior.
    await db.exec("reset role");
    assert.equal(
      await uno(`select ((select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname in ('public','privado') and p.prosrc like '%NV-%')
        + (select count(*) from pg_views where schemaname='public' and definition like '%NV-%'))::int`),
      0,
    );
  } finally {
    await db.close();
  }
});

test("PT-14.6: cliente nuevo sin vehículo, sin duplicar el documento", async () => {
  const { db, usar } = await baseErp();
  const crear = async (doc: string, nombre = "Taller Amigo SAC") =>
    Object.values(
      (
        await db.query<Record<string, unknown>>(
          "select public.crear_cliente_erp($1,$2,'064 111222','51999000111','a@example.com','Av. Uno 123')",
          [nombre, doc],
        )
      ).rows[0],
    )[0];
  try {
    await usar("caja");
    await assert.rejects(crear("20000000011"), /Acceso denegado/);
    await usar("vendedor");
    const id = await crear("20000000011");
    await assert.rejects(
      crear("2000000001-1", "Otro nombre"),
      /ya tiene ese DNI/,
    );
    await assert.rejects(crear("123"), /DNI\/RUC/);
    await assert.rejects(crear("", "A"), /nombre/);
    const filas = await db.query<{ id: string }>(
      "select id from public.clientes_busqueda_erp where busqueda ilike '%999000111%'",
    );
    assert.deepEqual(
      filas.rows.map((f) => f.id),
      [id],
    );
  } finally {
    await db.close();
  }
});

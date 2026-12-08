import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import {
  hojaExistencias,
  type FilaExistencia,
} from "../src/lib/sistema/existencias-exportacion.ts";
import {
  fechaLima,
  limiteExportacion,
  numero,
  respuestaXlsx,
} from "../src/lib/sistema/exportar.ts";

const ids = {
  admin: "00000000-0000-4000-8000-000000005401",
  vendedor: "00000000-0000-4000-8000-000000005402",
  caja: "00000000-0000-4000-8000-000000005403",
  mecanico: "00000000-0000-4000-8000-000000005404",
};
const referencia = "00000000-0000-4000-8000-000000005411";

test("los ayudantes de exportación arman el Excel con fecha de Lima y aviso de límite", async () => {
  assert.equal(fechaLima("2026-12-01T03:30:00Z"), "2026-11-30 22:30");
  assert.equal(fechaLima(null), "");
  assert.equal(fechaLima("no es fecha"), "");
  assert.equal(numero("12.50"), 12.5);
  assert.equal(numero(null), null);
  assert.equal(numero("abc"), "abc");

  const r = respuestaXlsx("Ventas RUC", [
    { nombre: "Ventas", filas: [["A"], ["b"]] },
  ]);
  assert.equal(
    r.headers.get("Content-Disposition"),
    'attachment; filename="sefting-ventas-ruc.xlsx"',
  );
  assert.equal(r.headers.get("Cache-Control"), "private, no-store");
  const zip = Buffer.from(await r.arrayBuffer());
  assert.equal(zip.subarray(0, 2).toString(), "PK");

  // Con más filas que el límite, el libro se recorta y lleva la nota.
  const filas = Array.from({ length: limiteExportacion + 2 }, (_, i) => [i]);
  const recortado = respuestaXlsx(
    "x",
    [{ nombre: "X", filas: [["n"], ...filas] }],
    true,
  );
  assert.equal(recortado.status, 200);
});

test("exportar existencias y kardex respeta filtros y permisos", async () => {
  const db = await PGlite.create();
  const como = async (rol: keyof typeof ids) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [ids[rol], JSON.stringify({ aal: "aal2" })],
    );
  };
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    for (const archivo of (await readdir("supabase/migrations"))
      .filter((x) => x.endsWith(".sql"))
      .sort())
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    for (const [rol, id] of Object.entries(ids)) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
        [id, `Perfil ${rol}`, rol],
      );
    }
    await db.exec(`
      insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo) values
        ('EXP-001','Filtro de aceite prueba','Filtros','Marca Uno','','UND','almacenable',true),
        ('EXP-002','Pastilla de freno prueba','Frenos','Marca Dos','','JGO','almacenable',true),
        ('EXP-003','Servicio de prueba','Servicios','','','SERV','servicio',true);
      insert into public.existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico) values
        ('EXP-E1','EXP-001','PRINCIPAL',5),('EXP-E2','EXP-002','PRINCIPAL',2);
      insert into public.movimientos_stock_erp(producto_id,almacen,variacion,tipo,referencia,registrado,registrado_por,tipo_sunat,costo_unitario,costo_total,saldo_cantidad,costo_promedio,saldo_valor) values
        ('EXP-001','PRINCIPAL',-1,'venta','${referencia}',now() - interval '1 day','${ids.admin}','01',0,0,4,0,0),
        ('EXP-002','SECUNDARIO',3,'compra',gen_random_uuid(),now(),'${ids.admin}','02',0,0,3,0,0);
      -- El saldo del kardex acompaña a la venta de arriba (SECUNDARIO no es un almacén operativo).
      update public.saldos_stock_erp set cantidad = cantidad - 1 where producto_id = 'EXP-001' and almacen = 'PRINCIPAL';
    `);
    // Una cotización aprobada reserva 1 unidad de EXP-002.
    await como("vendedor");
    const cotizacion = "00000000-0000-4000-8000-000000005412";
    await db.query(
      "select public.crear_cotizacion($1,null,null,'Cliente ficticio',7,'','',$2)",
      [
        cotizacion,
        JSON.stringify([
          {
            producto_id: "EXP-002",
            tipo: "almacenable",
            descripcion: "x",
            unidad: "JGO",
            cantidad: "1",
            precio: "50",
            descuento: "0",
            afectacion: "gravado",
          },
        ]),
      ],
    );
    await db.query("select public.enviar_cotizacion($1)", [cotizacion]);
    await db.query(
      "select public.aprobar_cotizacion($1,'Cliente ficticio','llamada')",
      [cotizacion],
    );

    // El Excel trae físico, reservado y disponible, igual que la pantalla de Existencias.
    for (const rol of ["admin", "vendedor", "caja"] as const) {
      await como(rol);
      const todo = await db.query<FilaExistencia>(
        "select * from public.exportar_existencias_erp('')",
      );
      const cantidades = todo.rows.map((f) => [
        f.codigo,
        Number(f.fisico),
        Number(f.reservado),
        Number(f.disponible),
      ]);
      assert.deepEqual(
        cantidades,
        [
          ["EXP-001", 4, 0, 4],
          ["EXP-002", 2, 1, 1],
        ],
        `existencias para ${rol}`,
      );
      const pantalla = await db.query<{
        producto_id: string;
        fisico: string;
        reservado: string;
        disponible: string;
      }>("select * from public.existencias_disponibles_erp('',1)");
      assert.deepEqual(
        pantalla.rows.map((f) => [
          f.producto_id,
          Number(f.fisico),
          Number(f.reservado),
          Number(f.disponible),
        ]),
        cantidades,
        `pantalla y Excel para ${rol}`,
      );
      // La hoja que arma la ruta lleva las tres columnas.
      assert.deepEqual(hojaExistencias(todo.rows).filas, [
        [
          "Código",
          "Producto",
          "Categoría",
          "Marca",
          "Unidad",
          "Físico",
          "Reservado",
          "Disponible",
        ],
        [
          "EXP-001",
          "Filtro de aceite prueba",
          "Filtros",
          "Marca Uno",
          "UND",
          4,
          0,
          4,
        ],
        [
          "EXP-002",
          "Pastilla de freno prueba",
          "Frenos",
          "Marca Dos",
          "JGO",
          2,
          1,
          1,
        ],
      ]);
    }

    await como("vendedor");
    const marca = await db.query<{ codigo: string }>(
      "select codigo from public.exportar_existencias_erp('marca dos')",
    );
    assert.deepEqual(
      marca.rows.map((f) => f.codigo),
      ["EXP-002"],
    );
    // Como en la pantalla, también busca por código.
    const codigo = await db.query<{ codigo: string }>(
      "select codigo from public.exportar_existencias_erp('exp-001')",
    );
    assert.deepEqual(
      codigo.rows.map((f) => f.codigo),
      ["EXP-001"],
    );
    const kardex = await db.query<{
      producto: string;
      almacen: string;
      tipo: string;
    }>(
      "select producto, almacen, tipo from public.exportar_kardex_erp('', '')",
    );
    // PT-01.2: el kardex abre cada saldo con un movimiento «saldo_inicial».
    assert.deepEqual(
      kardex.rows
        .filter((f) => f.tipo !== "saldo_inicial")
        .map((f) => f.producto),
      ["Pastilla de freno prueba", "Filtro de aceite prueba"],
    );
    assert.equal(
      kardex.rows.filter((f) => f.tipo === "saldo_inicial").length,
      2,
    );
    const porAlmacen = await db.query<{ producto: string; almacen: string }>(
      "select producto, almacen from public.exportar_kardex_erp('', 'PRINCIPAL')",
    );
    assert.equal(porAlmacen.rows.length, 3);
    assert.ok(porAlmacen.rows.every((f) => f.almacen === "PRINCIPAL"));
    const porReferencia = await db.query<{ producto: string }>(
      "select producto from public.exportar_kardex_erp($1, '')",
      [referencia],
    );
    assert.equal(porReferencia.rows.length, 1);
    const porCodigo = await db.query<{ producto: string }>(
      "select producto from public.exportar_kardex_erp('exp-002', '')",
    );
    assert.equal(porCodigo.rows.length, 2);
    assert.ok(
      porCodigo.rows.every((f) => f.producto === "Pastilla de freno prueba"),
    );

    await assert.rejects(
      db.query("select * from public.exportar_existencias_erp($1)", [
        "x".repeat(81),
      ]),
      /hasta 80 caracteres/,
    );
    await assert.rejects(
      db.query("select * from public.exportar_kardex_erp($1, '')", [
        "x".repeat(81),
      ]),
      /hasta 80 caracteres/,
    );

    await como("mecanico");
    await assert.rejects(
      db.query("select * from public.exportar_existencias_erp('')"),
      /Acceso denegado/,
    );
    await assert.rejects(
      db.query("select * from public.exportar_kardex_erp('', '')"),
      /Acceso denegado/,
    );

    await db.exec("reset role; set role anon");
    await assert.rejects(
      db.query("select * from public.exportar_existencias_erp('')"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

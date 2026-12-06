import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  articulo,
  parametrosArticulo,
} from "../src/lib/sistema/catalogo-formulario.ts";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

test("administración crea y edita productos y servicios; el resto solo consulta", async () => {
  const db = await PGlite.create();
  const admin = "00000000-0000-4000-8000-000000000201";
  const vendedor = "00000000-0000-4000-8000-000000000202";
  const mecanico = "00000000-0000-4000-8000-000000000203";
  const nuevo = "prd-11111111-2222-4333-8444-555555555555";
  const servicio = "prd-66666666-7777-4888-8999-aaaaaaaaaaaa";

  async function autenticar(id: string, aal: "aal1" | "aal2" = "aal2") {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [id, JSON.stringify({ aal })],
    );
  }
  const guardar = (
    id: string,
    tipo: string,
    nombre: string,
    extra: Partial<{
      sku: string | null;
      codigo: string | null;
      costo: number | null;
      precio: number | null;
      activo: boolean;
    }> = {},
  ) =>
    db.query<{ id: string }>(
      "select public.guardar_producto_erp($1,$2,$3,'Frenos','Bosch','',$4,$5,$6,$7,$8,$9) as id",
      [
        id,
        tipo,
        nombre,
        "",
        extra.sku ?? null,
        extra.codigo ?? null,
        extra.costo ?? null,
        extra.precio ?? null,
        extra.activo ?? true,
      ],
    );
  const listar = (tipo: string, termino = "") =>
    db.query<{
      id: string;
      nombre: string;
      costo: string | null;
      activo: boolean;
      total: string;
    }>("select * from public.listar_productos_erp($1,$2,50,0)", [
      tipo,
      termino,
    ]);

  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    const migraciones = (await readdir("supabase/migrations"))
      .filter(
        (archivo) =>
          archivo.endsWith(".sql") &&
          (archivo <= "20261203001500_maestros_productos.sql" ||
            archivo === "20261207010500_inventario_producto.sql"),
      )
      .sort();
    for (const archivo of migraciones) {
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    }
    for (const [id, rol] of [
      [admin, "admin"],
      [vendedor, "vendedor"],
      [mecanico, "mecanico"],
    ]) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Perfil maestros',$2,false)",
        [id, rol],
      );
    }
    await db.exec(`
      insert into public.productos(legacy_id,slug,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('LEG-1','pastilla-legacy','Pastilla legacy','Frenos','Bosch','','UND','almacenable',true,20,35);
    `);

    await db.exec("set role anon");
    await assert.rejects(() => listar("almacenable"), /permission denied/);

    await autenticar(vendedor);
    await assert.rejects(
      () => guardar(nuevo, "almacenable", "Filtro de aceite"),
      /Acceso denegado/,
    );
    await autenticar(mecanico);
    await assert.rejects(() => listar("almacenable"), /Acceso denegado/);
    await autenticar(admin, "aal1");
    await assert.rejects(
      () => guardar(nuevo, "almacenable", "Filtro de aceite"),
      /Acceso denegado/,
    );

    await autenticar(admin);
    await guardar(nuevo, "almacenable", "Filtro de aceite Ñandú", {
      sku: "fil-001",
      codigo: "7750000000011",
      costo: 12.5,
      precio: 25,
    });
    const args = parametrosArticulo(
      articulo.parse({
        id: servicio,
        nuevo: "si",
        tipo: "servicio",
        nombre: "Cambio de aceite",
        categoria: "Taller",
        descripcion: "",
        unidad: "",
        sku: "",
        costo: "",
        precio: "60",
        activo: "si",
      }),
    );
    await db.query(
      "select public.guardar_producto_erp($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)",
      [
        args.p_id,
        args.p_tipo,
        args.p_nombre,
        args.p_categoria,
        args.p_marca,
        args.p_descripcion,
        args.p_unidad,
        args.p_sku,
        args.p_codigo_barras,
        args.p_costo,
        args.p_precio,
        args.p_activo,
        args.p_unidad_sunat,
        args.p_stock_minimo,
        args.p_stock_maximo,
        args.p_ubicacion,
        args.p_permite_negativo,
      ],
    );
    await assert.rejects(
      () => guardar("prd-no-valido", "almacenable", "Otro"),
      /Identificador de alta inválido/,
    );
    await assert.rejects(
      () =>
        guardar(
          "prd-77777777-7777-4777-8777-777777777777",
          "almacenable",
          "Duplicado",
          { sku: "FIL-001" },
        ),
      /ya pertenece a "Filtro de aceite Ñandú"/,
    );
    await assert.rejects(
      () => guardar(nuevo, "servicio", "Filtro de aceite"),
      /No se puede cambiar el tipo/,
    );
    await assert.rejects(
      () => guardar(nuevo, "almacenable", "Filtro", { precio: 1.234 }),
      /Datos del producto inválidos/,
    );

    // Reintento idéntico: no duplica ni deja auditoría extra.
    await guardar(nuevo, "almacenable", "Filtro de aceite Ñandú", {
      sku: "FIL-001",
      codigo: "7750000000011",
      costo: 12.5,
      precio: 25,
    });
    // Edición de un producto importado y desactivación.
    await guardar("LEG-1", "almacenable", "Pastilla de freno", {
      costo: 20,
      precio: 39.9,
      activo: false,
    });

    await db.exec("reset role");
    const fila = (
      await db.query<{
        slug: string;
        sku: string;
        unidad: string;
        tipo: string;
      }>(
        "select slug,sku,unidad,tipo from public.productos where legacy_id=$1",
        [nuevo],
      )
    ).rows[0];
    assert.match(fila.slug, /^filtro-de-aceite-nandu-[0-9a-f]{6}$/);
    assert.equal(fila.sku, "FIL-001");
    assert.equal(fila.unidad, "UND");
    const serv = (
      await db.query<{ slug: string | null; unidad: string }>(
        "select slug,unidad from public.productos where legacy_id=$1",
        [servicio],
      )
    ).rows[0];
    assert.deepEqual(serv, { slug: null, unidad: "SERV" });
    const legacy = (
      await db.query<{ nombre: string; slug: string; activo: boolean }>(
        "select nombre,slug,activo from public.productos where legacy_id='LEG-1'",
      )
    ).rows[0];
    assert.deepEqual(legacy, {
      nombre: "Pastilla de freno",
      slug: "pastilla-legacy",
      activo: false,
    });
    const auditoria = (
      await db.query<{ operacion: string }>(
        "select operacion from public.auditoria where tabla='productos' order by fecha, operacion",
      )
    ).rows.map((fila) => fila.operacion);
    assert.deepEqual(auditoria.sort(), ["INSERT", "INSERT", "UPDATE"]);

    await autenticar(vendedor);
    const almacenables = (await listar("almacenable")).rows;
    assert.deepEqual(
      almacenables.map((p) => [p.nombre, p.activo, p.costo]),
      [
        ["Filtro de aceite Ñandú", true, null],
        ["Pastilla de freno", false, null],
      ],
    );
    assert.equal((await listar("almacenable", "7750000000011")).rows.length, 1);
    assert.equal(
      (await listar("servicio", "aceite")).rows[0].nombre,
      "Cambio de aceite",
    );
    await autenticar(admin);
    assert.equal(
      (await listar("almacenable", "fil-001")).rows[0].costo,
      "12.5",
    );
    // PT-02.1: datos de inventario del producto, validados en la base.
    const inventario = (
      minimo: number | null,
      maximo: number | null,
      unidad = "GLL",
      tipo = "almacenable",
      id = nuevo,
    ) =>
      db.query(
        "select public.guardar_producto_erp($1,$2,'Filtro de aceite Ñandú','Frenos','Bosch','','UND','FIL-001','7750000000011',12.5,25,true,$3,$4,$5,' Estante A-3 ',false)",
        [id, tipo, unidad, minimo, maximo],
      );
    await inventario(2, 10);
    assert.deepEqual(
      (
        await db.query(
          "select unidad_sunat, stock_minimo::float as minimo, stock_maximo::float as maximo, ubicacion, permite_negativo from public.listar_productos_erp('almacenable','fil-001',5,0)",
        )
      ).rows,
      [
        {
          unidad_sunat: "GLL",
          minimo: 2,
          maximo: 10,
          ubicacion: "Estante A-3",
          permite_negativo: false,
        },
      ],
    );
    await assert.rejects(inventario(11, 10), /mínimo no puede ser mayor/);
    await assert.rejects(inventario(1, 10, "XYZ"), /unidad de medida SUNAT/);
    await assert.rejects(
      inventario(1, 10, "ZZ", "servicio", servicio),
      /no lleva stock/,
    );
    assert.equal(
      articulo.safeParse({
        id: nuevo,
        nuevo: "no",
        tipo: "almacenable",
        nombre: "Filtro",
        categoria: "",
        descripcion: "",
        unidad: "",
        sku: "",
        costo: "",
        precio: "",
        activo: "si",
        stock_minimo: "5",
        stock_maximo: "2",
      }).success,
      false,
    );
    await autenticar(vendedor);
    await assert.rejects(inventario(2, 10), /Acceso denegado/);
    await autenticar(admin);
    const { modulos } = (
      await db.query<{ modulos: Record<string, boolean> }>(
        "select public.diagnostico_erp() as modulos",
      )
    ).rows[0];
    assert.equal(modulos.catalogo, true);
    assert.ok(Object.values(modulos).every(Boolean));
  } finally {
    await db.close();
  }
});

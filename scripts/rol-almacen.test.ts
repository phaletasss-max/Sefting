import assert from "node:assert/strict";
import { test } from "node:test";
import { rutaPermitidaAlmacen } from "../src/lib/sistema/menu.ts";
import { roles } from "../src/lib/sistema/schema.ts";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";

test("PT-31.1: el panel de almacén solo abre stock, productos y recepción de compras", () => {
  for (const ruta of [
    "/sistema/inventario",
    "/sistema/inventario/transferencias",
    "/sistema/productos",
    "/sistema/compras",
    "/sistema/documento/transferencia/abc",
  ])
    assert.equal(rutaPermitidaAlmacen(ruta), true, ruta);
  for (const ruta of [
    "/sistema",
    "/sistema/caja",
    "/sistema/ventas",
    "/sistema/facturacion",
    "/sistema/cxp",
    "/sistema/inventariox",
    "/sistema/documento/compra/abc",
  ])
    assert.equal(rutaPermitidaAlmacen(ruta), false, ruta);
  assert.ok(roles.includes("almacen"));
});

// PT-31.1: usuario, proveedor y productos ficticios.
const almacenero = "00000000-0000-4000-8000-000000003206";
const proveedor = "00000000-0000-4000-8000-000000003311";
const compra = "00000000-0000-4000-8000-000000003312";

test("PT-31.1: el rol de almacén recibe una compra, mueve y cuenta stock, y no ve dinero", async () => {
  const { db, usar } = await baseErp();
  const comoAlmacen = async () => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [almacenero, JSON.stringify({ aal: "aal1" })],
    );
  };
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('P-01','Filtro ficticio','Categoría','Prueba','','UND','almacenable',true,8,15);
      insert into public.existencias values ('ST-1','P-01','central',0);
    `);
    // El admin da de alta al usuario de almacén (el rol nuevo es válido en perfiles).
    await db.query("insert into auth.users (id) values ($1)", [almacenero]);
    await usar("admin");
    await db.query(
      "insert into public.perfiles (id,nombre,rol) values ($1,'Almacén de prueba','almacen')",
      [almacenero],
    );
    await assert.rejects(
      db.query(
        "insert into public.perfiles (id,nombre,rol) values (gen_random_uuid(),'Otro','gerente')",
      ),
      /perfiles_rol_check/,
    );
    await db.exec(
      "reset role; update public.perfiles set debe_cambiar_password = false where id = '" +
        almacenero +
        "'",
    );

    // El admin compra y aprueba; el almacén ve la orden por recibir sin importes.
    await usar("admin");
    await db.query(
      "select public.crear_proveedor_erp($1,'Proveedor Ficticio',null,null)",
      [proveedor],
    );
    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      compra,
      proveedor,
      JSON.stringify([
        { producto: "P-01", almacen: "central", cantidad: "5", costo: "8" },
      ]),
    ]);
    const { rows: envio } = await db.query<{ e: string }>(
      "select public.enviar_compra_aprobacion($1) as e",
      [compra],
    );
    if (envio[0].e !== "aprobada")
      await db.query("select public.aprobar_compra_erp($1)", [compra]);

    await comoAlmacen();
    const { rows: pendientes } = await db.query<{ c: unknown[] }>(
      "select public.compras_por_recibir_erp() as c",
    );
    assert.equal(pendientes[0].c.length, 1);
    const texto = JSON.stringify(pendientes[0].c);
    assert.ok(texto.includes("Filtro ficticio"));
    assert.ok(!/costo|total|subtotal|importe/.test(texto), texto);
    // La orden con costos no se lee directamente.
    assert.deepEqual(
      (await db.query("select * from public.compras_erp")).rows,
      [],
    );
    assert.deepEqual(
      (await db.query("select * from public.lineas_compra_erp")).rows,
      [],
    );
    // Recibe la compra: el stock entra al kardex.
    await db.query("select public.recibir_compra_erp($1,'F001-77',null)", [
      compra,
    ]);
    const { rows: existencias } = await db.query<{ existencia: string }>(
      "select existencia from public.consultar_existencias_sistema('Filtro',1)",
    );
    assert.equal(Number(existencias[0].existencia), 5);
    assert.equal(
      (
        await db.query<{ c: unknown[] }>(
          "select public.compras_por_recibir_erp() as c",
        )
      ).rows[0].c.length,
      0,
    );
    const { rows: kardex } = await db.query<{ tipo: string }>(
      "select tipo from public.kardex_stock_erp('P-01','',1)",
    );
    assert.deepEqual(kardex, [{ tipo: "compra" }]);

    // Productos sin costo ni precio de venta.
    const { rows: productos } = await db.query<{
      costo: string | null;
      precio_minorista: string | null;
    }>(
      "select costo, precio_minorista from public.listar_productos_erp('almacenable',null,10,0)",
    );
    assert.deepEqual(productos, [{ costo: null, precio_minorista: null }]);
    // El stock crítico no trae el costo de referencia.
    await db.exec(
      "reset role; update public.productos set stock_minimo = 10 where legacy_id = 'P-01'",
    );
    await comoAlmacen();
    const { rows: critico } = await db.query<{ costo_referencia: unknown }>(
      "select costo_referencia from public.stock_critico_erp()",
    );
    assert.deepEqual(critico, [{ costo_referencia: null }]);

    // Abre y cuenta un conteo, pero no lo aprueba ni ve su valor.
    const conteo = "00000000-0000-4000-8000-000000003313";
    await db.query("select public.abrir_conteo_erp($1,'central',null,null)", [
      conteo,
    ]);
    await db.query("select public.registrar_conteo_erp($1,'P-01',4,false)", [
      conteo,
    ]);
    const { rows: diferencias } = await db.query<{
      diferencia: string;
      costo_promedio: unknown;
      valor_diferencia: unknown;
    }>(
      "select diferencia, costo_promedio, valor_diferencia from public.conteo_diferencias_erp($1)",
      [conteo],
    );
    assert.equal(Number(diferencias[0].diferencia), -1);
    assert.equal(diferencias[0].costo_promedio, null);
    assert.equal(diferencias[0].valor_diferencia, null);
    await db.query("select public.cerrar_conteo_erp($1,false)", [conteo]);
    await assert.rejects(
      db.query("select public.aprobar_conteo_erp($1)", [conteo]),
      /Acceso denegado/,
    );
    // Las transferencias se leen sin su costo unitario.
    await assert.rejects(
      db.query("select costo_unitario from public.transferencia_lineas_erp"),
      /permission denied/,
    );

    // Sin caja, ventas, facturación, compras con costos ni administración.
    for (const sql of [
      "select public.abrir_turno_caja(gen_random_uuid(), 100)",
      "select public.crear_compra_erp(gen_random_uuid(),'" +
        proveedor +
        "','[]'::jsonb)",
      "select public.anular_compra_erp('" + compra + "','motivo')",
      "select public.ajustar_stock_erp(gen_random_uuid(),'P-01','central',1,'Ajuste de prueba')",
      "select public.guardar_categoria_producto_erp(null,'Nueva',true)",
      "select public.permisos_erp()",
      "select public.historial_costos_erp(array['P-01'])",
    ])
      await assert.rejects(db.query(sql), /Acceso denegado/, sql);
    for (const tabla of [
      "caja_turnos",
      "caja_movimientos",
      "ventas_taller",
      "pagos_proveedor_erp",
      "proveedores_erp",
      "auditoria",
    ])
      assert.deepEqual(
        (await db.query(`select * from public.${tabla}`)).rows,
        [],
        tabla,
      );

    // Los demás roles conservan lo que veían; el mecánico sigue sin inventario.
    for (const rol of ["vendedor", "caja"] as const) {
      await usar(rol);
      assert.equal(
        (
          await db.query(
            "select * from public.consultar_existencias_sistema('Filtro',1)",
          )
        ).rows.length,
        1,
        rol,
      );
    }
    await usar("mecanico");
    assert.deepEqual(
      (
        await db.query(
          "select * from public.consultar_existencias_sistema('Filtro',1)",
        )
      ).rows,
      [],
    );
    // El admin ve quién recibió la compra.
    await usar("admin");
    const { rows: recibida } = await db.query<{ recibida_por: string }>(
      "select recibida_por from public.compras_erp where id = $1",
      [compra],
    );
    assert.deepEqual(recibida, [{ recibida_por: almacenero }]);
    assert.notEqual(almacenero, usuariosPrueba.admin);
  } finally {
    await db.close();
  }
});

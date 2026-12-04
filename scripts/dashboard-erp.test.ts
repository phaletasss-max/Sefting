import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

type Dashboard = {
  ventas_anio: string;
  ventas_cantidad_anio: number;
  ventas_totales_anio: string;
  ventas_fiscales_anio: string;
  compras_anio: string;
  cxp_pendiente: string;
  productos_activos: number;
  servicios_activos: number;
  caja_efectivo: string;
  caja_turnos_abiertos: number;
  cobros_hoy: Record<string, string>;
  cpe: Record<string, { cantidad: number; importe: string }>;
  doce_meses: {
    mes: string;
    ventas: string;
    compras: string;
    diferencia: string;
  }[];
  top_productos: { nombre: string; tipo: string; cantidad: string }[];
  regimen_tributario: string | null;
};

test("el dashboard separa la vista demo (todo) de la vista RUC (solo aceptado por SUNAT)", async () => {
  const db = await PGlite.create();
  const admin = "00000000-0000-4000-8000-000000000301";
  const caja = "00000000-0000-4000-8000-000000000302";
  const vendedor = "00000000-0000-4000-8000-000000000303";
  const fiscal = "00000000-0000-4000-8000-00000000a001";
  const interna = "00000000-0000-4000-8000-00000000a002";
  const anulada = "00000000-0000-4000-8000-00000000a003";
  const antigua = "00000000-0000-4000-8000-00000000a004";
  const proveedor = "00000000-0000-4000-8000-00000000b001";

  async function autenticar(id: string) {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [id, JSON.stringify({ aal: "aal2" })],
    );
  }
  const dashboard = async (vista: string) =>
    (
      await db.query<{ d: Dashboard }>("select public.dashboard_erp($1) as d", [
        vista,
      ])
    ).rows[0].d;

  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    const migraciones = (await readdir("supabase/migrations"))
      .filter(
        (archivo) =>
          archivo.endsWith(".sql") &&
          archivo <= "20261203001600_dashboard_erp.sql",
      )
      .sort();
    for (const archivo of migraciones) {
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    }
    for (const [id, rol] of [
      [admin, "admin"],
      [caja, "caja"],
      [vendedor, "vendedor"],
    ]) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Perfil dashboard',$2,false)",
        [id, rol],
      );
    }

    await db.exec(
      `
      insert into public.empresa(legacy_id,nombre,nombre_comercial,ruc,direccion,ciudad,telefono,whatsapp,email,rubro,eslogan)
      values ('config-empresa','Sefting SAC','Sefting','20123456789','Av. Uno','Arequipa','054','51987654321','a@b.pe','Taller','');
      insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista) values
        ('P1','Filtro de aceite','Filtros','Bosch','','UND','almacenable',true,29.5),
        ('P2','Bujía','Encendido','NGK','','UND','almacenable',false,10),
        ('S1','Cambio de aceite','Servicios','','','SERV','servicio',true,118);
      insert into public.ventas_taller(id,cliente,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        ('${fiscal}','Cliente fiscal',100,18,now(),'${admin}','{}'),
        ('${interna}','Cliente interno',50,9,now(),'${admin}','{}'),
        ('${anulada}','Cliente anulado',847.46,152.54,now(),'${admin}','{}'),
        ('${antigua}','Cliente antiguo',423.73,76.27,now() - interval '400 days','${admin}','{}');
      update public.ventas_taller set anulada = now(), anulada_por = '${admin}', motivo_anulacion = 'Error de registro'
        where id = '${anulada}';
      insert into public.ventas_taller_items(venta_id,orden,tipo,descripcion,cantidad,precio_unitario,producto_id,almacen,precio_con_igv) values
        ('${fiscal}',1,'servicio','Cambio de aceite',1,100,null,null,null),
        ('${interna}',1,'repuesto','Filtro de aceite',2,25,'P1','A1',29.5),
        ('${anulada}',1,'servicio','Servicio anulado',5,169.49,null,null,null);
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('produccion','F001',2),('pruebas','F001',2);
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por)
        values ('${fiscal}','produccion','factura','F001',1,'aceptado','Cliente fiscal SAC','20999999999','Av. Dos',current_date,'${admin}');
      insert into public.proveedores_erp(id,nombre,creado_por) values ('${proveedor}','Proveedor SAC','${admin}');
      insert into public.compras_erp(id,proveedor_id,proveedor_nombre,total,creada_por,recibida_en) values
        (gen_random_uuid(),'${proveedor}','Proveedor SAC',80,'${admin}',now()),
        (gen_random_uuid(),'${proveedor}','Proveedor SAC',30,'${admin}',now() - interval '400 days'),
        (gen_random_uuid(),'${proveedor}','Proveedor SAC',999,'${admin}',null);
      insert into public.caja_turnos(id,operador_id,apertura) values (gen_random_uuid(),'${caja}',100);
      insert into public.ventas_taller_cobros(id,venta_id,importe,medio,registrado_por) values
        (gen_random_uuid(),'${interna}',59,'efectivo','${caja}'),
        (gen_random_uuid(),'${fiscal}',118,'tarjeta','${caja}');
      insert into public.devoluciones_mostrador(venta_id,motivo,importe,registrada,registrada_por)
        values ('${interna}','Producto fallado',9,now(),'${admin}');
    `,
    );

    await db.exec("set role anon");
    await assert.rejects(() => dashboard("demo"), /permission denied/);
    await autenticar(vendedor);
    await assert.rejects(() => dashboard("demo"), /Acceso denegado/);
    await autenticar(caja);
    await assert.rejects(() => dashboard("todo"), /Vista inválida/);
    await assert.rejects(
      () => db.query("select public.actualizar_regimen_tributario('RMT')"),
      /Acceso denegado/,
    );

    const demo = await dashboard("demo");
    assert.equal(Number(demo.ventas_anio), 168);
    assert.equal(demo.ventas_cantidad_anio, 2);
    assert.equal(Number(demo.ventas_totales_anio), 177);
    assert.equal(Number(demo.ventas_fiscales_anio), 118);
    assert.equal(Number(demo.compras_anio), 80);
    assert.equal(Number(demo.cxp_pendiente), 110);
    assert.equal(demo.productos_activos, 1);
    assert.equal(demo.servicios_activos, 1);
    assert.equal(Number(demo.caja_efectivo), 159);
    assert.equal(demo.caja_turnos_abiertos, 1);
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(demo.cobros_hoy).map(([k, v]) => [k, Number(v)]),
      ),
      { efectivo: 59, tarjeta: 118 },
    );
    assert.equal(demo.cpe.aceptado.cantidad, 1);
    assert.equal(demo.doce_meses.length, 12);
    const actual = demo.doce_meses.at(-1)!;
    assert.deepEqual(
      [actual.ventas, actual.compras, actual.diferencia].map(Number),
      [168, 80, 88],
    );
    assert.deepEqual(
      demo.top_productos.map((p) => [p.nombre, Number(p.cantidad)]),
      [
        ["Filtro de aceite", 2],
        ["Cambio de aceite", 1],
      ],
    );
    assert.equal(demo.regimen_tributario, null);

    const ruc = await dashboard("ruc");
    assert.equal(Number(ruc.ventas_anio), 118);
    assert.equal(ruc.ventas_cantidad_anio, 1);
    assert.deepEqual(
      Object.fromEntries(
        Object.entries(ruc.cobros_hoy).map(([k, v]) => [k, Number(v)]),
      ),
      { tarjeta: 118 },
    );
    assert.deepEqual(
      ruc.top_productos.map((p) => p.nombre),
      ["Cambio de aceite"],
    );
    assert.deepEqual(
      [ruc.doce_meses.at(-1)!.ventas, ruc.doce_meses.at(-1)!.diferencia].map(
        Number,
      ),
      [118, 38],
    );

    await autenticar(admin);
    await assert.rejects(
      () => db.query("select public.actualizar_regimen_tributario('OTRO')"),
      /Régimen inválido/,
    );
    await db.query("select public.actualizar_regimen_tributario('RMT')");
    assert.equal((await dashboard("ruc")).regimen_tributario, "RMT");
  } finally {
    await db.close();
  }
});

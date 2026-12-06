import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";

const ids = {
  admin: "00000000-0000-4000-8000-000000000501",
  vendedor: "00000000-0000-4000-8000-000000000502",
  caja: "00000000-0000-4000-8000-000000000503",
};

async function preparar() {
  const db = await PGlite.create();
  await db.exec(
    "create role anon; create role authenticated; create role service_role bypassrls;",
  );
  await createAuthFixture(db);
  const migraciones = (await readdir("supabase/migrations"))
    .filter((archivo) => archivo.endsWith(".sql"))
    .sort();
  for (const archivo of migraciones)
    await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
  for (const [rol, id] of Object.entries(ids)) {
    await db.query("insert into auth.users(id) values ($1)", [id]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
      [id, `Perfil ${rol}`, rol],
    );
  }
  await db.exec(`
    insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista)
    values ('P-01','Filtro de aceite','Filtros','Bosch','','UND','almacenable',true,23.6),
           ('P-02','Bujía','Motor','NGK','','UND','almacenable',true,11.8);
    insert into public.existencias(legacy_id,producto_legacy_id,almacen_legacy_id,fisico)
    values ('E-01','P-01','central',10), ('E-02','P-02','central',10);
  `);
  const como = async (rol: keyof typeof ids) => {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [ids[rol], JSON.stringify({ aal: "aal2" })],
    );
  };
  const uno = async <T>(sql: string, valores: unknown[] = []) =>
    (await db.query<{ r: T }>(sql, valores)).rows[0]?.r;
  const stock = async (producto: string) => {
    await db.exec("reset role");
    return Number(
      await uno<string>(
        "select coalesce(sum(variacion),0)::text as r from public.movimientos_stock_erp where producto_id=$1 and tipo <> 'saldo_inicial'",
        [producto],
      ),
    );
  };
  return { db, como, uno, stock };
}

test("clientes, cotizaciones y ventas de taller se corrigen sin perder el rastro", async () => {
  const { db, como, uno, stock } = await preparar();
  try {
    await como("vendedor");
    const vehiculo = await uno<string>(
      "select public.registrar_vehiculo($1) as r",
      [
        {
          cliente_id: "",
          nombre: "Ana Torres",
          documento: "12345678",
          telefono: "",
          placa: "ABC123",
          marca: "Toyota",
          modelo: "Yaris",
          kilometraje: 1000,
          anio: "",
          color: "",
          vin: "",
        },
      ],
    );
    const cliente = await uno<string>(
      "select cliente_id as r from public.vehiculos where id=$1",
      [vehiculo],
    );

    // Clientes
    await db.query(
      "select public.actualizar_cliente($1,'Ana María Torres','DNI 12345678','959000111',true)",
      [cliente],
    );
    assert.deepEqual(
      (
        await db.query(
          "select nombre,documento,telefono,documento_normalizado from public.clientes where id=$1",
          [cliente],
        )
      ).rows[0],
      {
        nombre: "Ana María Torres",
        documento: "DNI 12345678",
        telefono: "959000111",
        documento_normalizado: "12345678",
      },
    );
    await assert.rejects(
      db.query(
        "select public.actualizar_cliente($1,'Ana María Torres',null,null,false)",
        [cliente],
      ),
      /Solo administración/,
    );
    await como("admin");
    await uno("select public.registrar_vehiculo($1)::text as r", [
      {
        cliente_id: "",
        nombre: "Luis Rojas",
        documento: "87654321",
        telefono: "",
        placa: "XYZ987",
        marca: "Kia",
        modelo: "Rio",
        kilometraje: 500,
        anio: "",
        color: "",
        vin: "",
      },
    ]);
    await assert.rejects(
      db.query(
        "select public.actualizar_cliente($1,'Ana Torres','87654321',null,true)",
        [cliente],
      ),
      /Otro cliente ya tiene ese DNI\/RUC/,
    );
    await como("caja");
    await assert.rejects(
      db.query("select public.actualizar_cliente($1,'Ana',null,null,true)", [
        cliente,
      ]),
      /Acceso denegado/,
    );

    // Cotización: se corrige y vuelve a requerir aprobación
    await como("vendedor");
    const visita = await uno<string>("select public.ingresar_visita($1) as r", [
      {
        vehiculo_id: vehiculo,
        kilometraje: 1200,
        combustible: "1/2",
        observaciones: "",
      },
    ]);
    const avanzar = (estado: string, extra: object = {}) =>
      db.query("select public.avanzar_visita($1)", [
        { id: visita, estado, ...extra },
      ]);
    await avanzar("cotizado", {
      descripcion: "Cambio de aceite",
      subtotal: "100",
    });
    await db.query(
      "select public.editar_cotizacion($1,'Cambio de aceite y filtro',120)",
      [visita],
    );
    await avanzar("aprobado");
    await db.query(
      "select public.editar_cotizacion($1,'Cambio de aceite y filtro',120.5)",
      [visita],
    );
    assert.equal(
      await uno("select estado as r from public.visitas where id=$1", [visita]),
      "cotizado",
    );
    await db.query(
      "select public.editar_cotizacion($1,'Cambio de aceite y filtro',120)",
      [visita],
    );
    await avanzar("aprobado");

    const items = [
      {
        tipo: "servicio",
        descripcion: "Mano de obra",
        cantidad: "1",
        precio: "100",
      },
      {
        tipo: "repuesto",
        descripcion: "Filtro de aceite",
        cantidad: "1",
        precio: "20",
        producto_id: "P-01",
        almacen: "central",
      },
    ];
    const venta = await uno<string>(
      "select public.crear_venta_taller($1,$2) as r",
      [visita, JSON.stringify(items)],
    );
    assert.equal(await stock("P-01"), -1);
    await como("vendedor");
    await assert.rejects(
      db.query("select public.editar_cotizacion($1,'Otro',90)", [visita]),
      /ya tiene una venta/,
    );

    // Anular la venta de taller libera la visita para venderla de nuevo
    await assert.rejects(
      db.query(
        "select public.anular_venta_mostrador($1,'Error de digitación')",
        [venta],
      ),
      /Acceso denegado/,
    );
    await como("admin");
    await db.query(
      "select public.anular_venta_mostrador($1,'Precio del filtro equivocado')",
      [venta],
    );
    assert.equal(await stock("P-01"), 0);
    await como("vendedor");
    assert.equal(
      await uno(
        "select count(*)::int as r from public.cotizaciones_para_venta where visita_id=$1",
        [visita],
      ),
      1,
    );
    const segunda = await uno<string>(
      "select public.crear_venta_taller($1,$2) as r",
      [visita, JSON.stringify(items)],
    );
    assert.notEqual(segunda, venta);
    assert.equal(
      await uno("select public.crear_venta_taller($1,$2)::text as r", [
        visita,
        JSON.stringify(items),
      ]),
      segunda,
    );

    // Devolución de una venta de taller cobrada con tarjeta
    await como("caja");
    const cobro = "00000000-0000-4000-8000-00000000d001";
    await db.query(
      "select public.registrar_cobro_taller($1,$2,141.6,'tarjeta','VOUCHER-1')",
      [cobro, segunda],
    );
    await db.query(
      "select public.devolver_venta_mostrador($1,'El cliente desistió',$2)",
      [segunda, JSON.stringify({ [cobro]: "REV-1" })],
    );
    assert.equal(await stock("P-01"), 0);
    await como("caja");
    assert.deepEqual(
      (
        await db.query(
          "select saldo::text,devuelto::text,anulada is not null as anulada from public.resumen_ventas_taller where id=$1",
          [segunda],
        )
      ).rows[0],
      { saldo: "0", devuelto: "141.60", anulada: true },
    );

    // Retiro sin trabajo: la cotización queda rechazada y la visita cerrada
    await como("vendedor");
    const vehiculo2 = await uno<string>(
      "select id as r from public.vehiculos where placa='XYZ987'",
    );
    const visita2 = await uno<string>(
      "select public.ingresar_visita($1) as r",
      [
        {
          vehiculo_id: vehiculo2,
          kilometraje: 600,
          combustible: "lleno",
          observaciones: "",
        },
      ],
    );
    await db.query("select public.avanzar_visita($1)", [
      {
        id: visita2,
        estado: "cotizado",
        descripcion: "Frenos",
        subtotal: "300",
      },
    ]);
    await db.query("select public.avanzar_visita($1)", [
      { id: visita2, estado: "aprobado" },
    ]);
    await assert.rejects(
      db.query("select public.retirar_sin_trabajo($1,'Muy caro',500)", [
        visita2,
      ]),
      /Kilometraje inválido/,
    );
    await db.query(
      "select public.retirar_sin_trabajo($1,'El cliente no aceptó el presupuesto',600)",
      [visita2],
    );
    assert.deepEqual(
      (
        await db.query(
          "select v.estado, v.salida is not null as cerrada, q.motivo_rechazo, (select count(*)::int from public.actas a where a.visita_id=v.id and a.tipo='salida') as actas from public.visitas v join public.cotizaciones q on q.visita_id=v.id where v.id=$1",
          [visita2],
        )
      ).rows[0],
      {
        estado: "entregado",
        cerrada: true,
        motivo_rechazo: "El cliente no aceptó el presupuesto",
        actas: 1,
      },
    );
    await assert.rejects(
      db.query("select public.crear_venta_taller($1,$2)", [
        visita2,
        JSON.stringify([
          {
            tipo: "servicio",
            descripcion: "Frenos",
            cantidad: "1",
            precio: "300",
          },
        ]),
      ]),
      /rechazada/,
    );
    await assert.rejects(
      db.query("select public.editar_cotizacion($1,'Frenos',250)", [visita2]),
      /no tiene una cotización vigente|está cancelada/,
    );

    await como("admin");
    const modulos = await uno<Record<string, boolean>>(
      "select public.diagnostico_erp() as r",
    );
    assert.equal(modulos?.correcciones, true);
    assert.equal(modulos?.notas_credito, true);
    assert.ok(Object.values(modulos ?? {}).every(Boolean));
  } finally {
    await db.close();
  }
});

test("las órdenes de compra se corrigen o anulan antes de recibirse", async () => {
  const { db, como, uno, stock } = await preparar();
  try {
    await como("admin");
    const proveedor = "00000000-0000-4000-8000-00000000e001";
    const orden = "00000000-0000-4000-8000-00000000e002";
    const otra = "00000000-0000-4000-8000-00000000e003";
    await db.query(
      "select public.crear_proveedor_erp($1,'Repuestos del Sur','20111111111','')",
      [proveedor],
    );
    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      orden,
      proveedor,
      JSON.stringify([
        { producto: "P-01", almacen: "central", cantidad: "2", costo: "10.50" },
      ]),
    ]);
    await db.query("select public.editar_compra_erp($1,$2)", [
      orden,
      JSON.stringify([
        { producto: "P-01", almacen: "central", cantidad: "3", costo: "10.00" },
        { producto: "P-02", almacen: "central", cantidad: "4", costo: "5.25" },
      ]),
    ]);
    assert.equal(
      await uno("select total::text as r from public.compras_erp where id=$1", [
        orden,
      ]),
      "51.00",
    );
    await assert.rejects(
      db.query("select public.editar_compra_erp($1,$2)", [
        orden,
        JSON.stringify([
          { producto: "P-01", almacen: "central", cantidad: "1", costo: "1" },
          { producto: "P-01", almacen: "central", cantidad: "1", costo: "2" },
        ]),
      ]),
      /una sola línea/,
    );
    await db.exec("reset role");
    assert.equal(
      await uno(
        "select count(*)::int as r from public.auditoria where tabla='lineas_compra_erp' and operacion='DELETE'",
      ),
      1,
    );

    await como("caja");
    await assert.rejects(
      db.query("select public.anular_compra_erp($1,'Proveedor sin stock')", [
        orden,
      ]),
      /Acceso denegado/,
    );
    await como("admin");
    await db.query(
      "select public.anular_compra_erp($1,'Proveedor sin stock')",
      [orden],
    );
    await db.query(
      "select public.anular_compra_erp($1,'Proveedor sin stock')",
      [orden],
    );
    await assert.rejects(
      db.query("select public.recibir_compra_erp($1,'F001-1',null)", [orden]),
      /anulada/,
    );
    await assert.rejects(
      db.query("select public.editar_compra_erp($1,$2)", [
        orden,
        JSON.stringify([
          { producto: "P-01", almacen: "central", cantidad: "1", costo: "1" },
        ]),
      ]),
      /pendiente de recepción/,
    );

    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      otra,
      proveedor,
      JSON.stringify([
        { producto: "P-02", almacen: "central", cantidad: "1", costo: "4" },
      ]),
    ]);
    // Desde PT-08.1 la orden se aprueba antes de recibirla.
    await db.query("select public.enviar_compra_aprobacion($1)", [otra]);
    await db.query("select public.aprobar_compra_erp($1)", [otra]);
    await db.query("select public.recibir_compra_erp($1,'F001-2',null)", [
      otra,
    ]);
    await assert.rejects(
      db.query("select public.anular_compra_erp($1,'Ya llegó')", [otra]),
      /ya se recibió/,
    );
    assert.equal(await stock("P-02"), 1);
  } finally {
    await db.close();
  }
});

test("una venta con comprobante aceptado solo se anula con nota de crédito", async () => {
  const { db, como, uno, stock } = await preparar();
  try {
    const venta = "00000000-0000-4000-8000-00000000f001";
    const rechazada = "00000000-0000-4000-8000-00000000f002";
    const cobro = "00000000-0000-4000-8000-00000000f003";
    await db.exec(`
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada_por,solicitud_mostrador) values
        ('${venta}','Transportes Uno SAC','20999999990',20,3.6,'${ids.admin}','[]'),
        ('${rechazada}','Juan Pérez','12345678',10,1.8,'${ids.admin}','[]');
      insert into public.ventas_taller_items(venta_id,orden,tipo,descripcion,cantidad,precio_unitario,producto_id,almacen,precio_con_igv) values
        ('${venta}',1,'repuesto','Filtro de aceite',1,20,'P-01','central',23.6),
        ('${rechazada}',1,'repuesto','Bujía',1,10,'P-02','central',11.8);
      insert into public.ventas_taller_cobros(id,venta_id,importe,medio,referencia,registrado_por) values
        ('${cobro}','${venta}',23.6,'transferencia','OP-1','${ids.admin}');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('pruebas','F001',2),('pruebas','B001',2);
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por) values
        ('${venta}','pruebas','factura','F001',1,'aceptado','Transportes Uno SAC','20999999990','Calle Dos 202',current_date,'${ids.admin}'),
        ('${rechazada}','pruebas','boleta','B001',1,'rechazado','Juan Pérez','12345678','',current_date,'${ids.admin}');
    `);

    // Comprobante rechazado: la venta se anula como cualquier otra
    await como("admin");
    await db.query(
      "select public.anular_venta_mostrador($1,'Boleta rechazada')",
      [rechazada],
    );
    assert.equal(await stock("P-02"), 1);

    // Comprobante aceptado: el ERP exige la nota de crédito
    await como("caja");
    await assert.rejects(
      db.query("select public.devolver_venta_mostrador($1,'Desistió',$2)", [
        venta,
        JSON.stringify({ [cobro]: "REV-9" }),
      ]),
      /emite una nota de crédito/,
    );
    await como("vendedor");
    await assert.rejects(
      db.query(
        "select public.preparar_nota_credito($1,'pruebas','FC01',1,'01','Anulación de la operación')",
        [venta],
      ),
      /Acceso denegado/,
    );
    await como("admin");
    await assert.rejects(
      db.query(
        "select public.preparar_nota_credito($1,'pruebas','F001',1,'01','Anulación de la operación')",
        [venta],
      ),
      /serie propia/,
    );
    await assert.rejects(
      db.query(
        "select public.preparar_nota_credito($1,'pruebas','BC01',1,'01','Anulación de la operación')",
        [venta],
      ),
      /misma letra/,
    );
    await assert.rejects(
      db.query(
        "select public.preparar_nota_credito($1,'produccion','FC01',1,'01','Anulación de la operación')",
        [venta],
      ),
      /otro ambiente/,
    );
    const nota = await uno<string>(
      "select public.preparar_nota_credito($1,'pruebas','fc01',5,'01','Anulación de la operación') as r",
      [venta],
    );
    assert.equal(
      await uno(
        "select public.preparar_nota_credito($1,'pruebas','FC01',5,'01','Anulación de la operación')::text as r",
        [venta],
      ),
      nota,
    );
    assert.deepEqual(
      (
        await db.query(
          "select serie,numero,tipo_afectado,estado from public.notas_credito_erp where id=$1",
          [nota],
        )
      ).rows[0],
      {
        serie: "FC01",
        numero: 5,
        tipo_afectado: "factura",
        estado: "preparado",
      },
    );
    await assert.rejects(
      db.query(
        "select public.registrar_respuesta_nota_credito($1,'aceptado','0','ok',null,null,null,null,'simulado')",
        [nota],
      ),
      /permission denied/,
    );
    assert.equal(
      await uno("select public.iniciar_envio_nota_credito($1) as r", [nota]),
      true,
    );
    assert.deepEqual(
      (
        await db.query(
          "select id,estado from public.notas_credito_por_consultar()",
        )
      ).rows,
      [{ id: nota, estado: "enviando" }],
    );

    await db.exec("reset role; set role service_role");
    assert.equal(
      await uno(
        "select public.registrar_respuesta_nota_credito($1,'aceptado','0','Aceptada',null,null,null,null,'simulado') as r",
        [nota],
      ),
      true,
    );

    // Con la nota aceptada ya no entran cobros y la devolución regresa dinero y stock
    await como("caja");
    await assert.rejects(
      db.query(
        "select public.registrar_cobro_taller(gen_random_uuid(),$1,1,'tarjeta','X')",
        [venta],
      ),
      /nota de crédito|excede el saldo/,
    );
    await db.query("select public.devolver_venta_mostrador($1,'Desistió',$2)", [
      venta,
      JSON.stringify({ [cobro]: "REV-9" }),
    ]);
    assert.equal(await stock("P-01"), 1);
  } finally {
    await db.close();
  }
});

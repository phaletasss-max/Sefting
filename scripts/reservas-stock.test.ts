import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { prepararTaller } from "./taller-fixture.ts";

/** Base con dos repuestos ficticios (stock inicial por existencias) y helpers de cotización. */
async function base() {
  const t = await prepararTaller();
  await t.db.exec(`
    insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
    values ('RS-FILTRO','Filtro de aceite ficticio','Filtros','Prueba','','NIU','almacenable',true,10,23.6),
      ('RS-PASTILLA','Pastilla de freno ficticia','Frenos','Prueba','','NIU','almacenable',true,40,118);
    insert into public.existencias values ('RS-E1','RS-FILTRO','ALM01',5),('RS-E2','RS-PASTILLA','ALM01',1);
  `);
  const linea = (producto: string, cantidad: string, precio: string) => ({
    producto_id: producto,
    tipo: "almacenable",
    descripcion: "x",
    unidad: "NIU",
    cantidad,
    precio,
    descuento: "0",
    afectacion: "gravado",
  });
  /** Crea, envía y aprueba una cotización (de mostrador si no hay visita). */
  const aprobada = async (lineas: object[], visita: string | null = null) => {
    await t.como("vendedor");
    const id = randomUUID();
    await t.db.query(
      "select public.crear_cotizacion($1,$2,null,$3,7,'','',$4)",
      [id, visita, visita ? null : "Cliente ficticio", JSON.stringify(lineas)],
    );
    await t.db.query("select public.enviar_cotizacion($1)", [id]);
    await t.db.query(
      "select public.aprobar_cotizacion($1,'Cliente ficticio','whatsapp')",
      [id],
    );
    return id;
  };
  const reservas = (cotizacion: string) =>
    t.filas<{
      producto_id: string;
      almacen: string;
      cantidad: string;
      estado: string;
      orden: string | null;
    }>(
      "select producto_id, almacen, trim_scale(cantidad)::text as cantidad, estado, orden_id::text as orden from public.reservas_stock_erp where cotizacion_id=$1 order by creada, producto_id",
      [cotizacion],
    );
  /** Saldo físico en ALM01 (como superusuario: el saldo solo lo lee administración). */
  const saldo = async (producto: string) => {
    await t.db.exec("reset role");
    return t.uno<string>(
      "select trim_scale(cantidad)::text as r from public.saldos_stock_erp where producto_id=$1 and almacen='ALM01'",
      [producto],
    );
  };
  const vender = (producto: string, cantidad: string, precio: string) =>
    t.db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      randomUUID(),
      JSON.stringify([{ producto, almacen: "ALM01", cantidad, precio }]),
    ]);
  return { ...t, linea, aprobada, reservas, saldo, vender };
}

test("PT-04.1: aprobar reserva; lo reservado no se vende en mostrador ni se transfiere", async () => {
  const { db, como, uno, linea, aprobada, reservas, saldo, vender } =
    await base();
  try {
    const cot = await aprobada([
      linea("RS-FILTRO", "3", "23.60"),
      linea("RS-PASTILLA", "2", "118.00"),
    ]);
    // Solo hay 1 pastilla: se reserva lo disponible y el resto queda como faltante.
    assert.deepEqual(await reservas(cot), [
      {
        producto_id: "RS-FILTRO",
        almacen: "ALM01",
        cantidad: "3",
        estado: "activa",
        orden: null,
      },
      {
        producto_id: "RS-PASTILLA",
        almacen: "ALM01",
        cantidad: "1",
        estado: "activa",
        orden: null,
      },
    ]);
    const detalle = await uno<
      { solicitada: number; reservada: number; faltante: number }[]
    >("select public.reservas_cotizacion_erp($1) as r", [cot]);
    assert.deepEqual(
      detalle?.map((d) => [d.solicitada, d.reservada, d.faltante]),
      [
        [3, 3, 0],
        [2, 1, 1],
      ],
    );
    // La reserva no mueve el kardex.
    assert.equal(await saldo("RS-FILTRO"), "5");

    // Disponible = 5 − 3 = 2: vender 3 falla con el detalle; vender 2 pasa.
    await como("vendedor");
    await assert.rejects(
      vender("RS-FILTRO", "3", "23.6"),
      /Stock reservado: de Filtro de aceite ficticio en ALM01 hay 5, de los que 3 están reservados.*Disponible: 2/,
    );
    await vender("RS-FILTRO", "2", "23.6");
    await assert.rejects(vender("RS-PASTILLA", "1", "118"), /Stock reservado/);

    // Una segunda cotización ya no encuentra disponible: no reserva nada.
    const otra = await aprobada([linea("RS-FILTRO", "1", "23.60")]);
    assert.deepEqual(await reservas(otra), []);

    // Tampoco se transfiere lo reservado.
    await como("admin");
    await db.query(
      "select public.crear_almacen_erp($1,'ALM02','Almacén ficticio 2',null,null)",
      [randomUUID()],
    );
    await assert.rejects(
      db.query(
        "select public.enviar_transferencia_erp($1,'ALM01','ALM02',$2,null)",
        [
          randomUUID(),
          JSON.stringify([{ producto: "RS-FILTRO", cantidad: "1" }]),
        ],
      ),
      /Stock reservado/,
    );

    // Liberar a mano: con motivo y solo admin o vendedor.
    const id = await uno<string>(
      "select id::text as r from public.reservas_stock_erp where cotizacion_id=$1 and producto_id='RS-PASTILLA'",
      [cot],
    );
    await como("caja");
    await assert.rejects(
      db.query("select public.liberar_reserva_erp($1,'Cliente desiste')", [id]),
      { code: "42501" },
    );
    await como("vendedor");
    await assert.rejects(
      db.query("select public.liberar_reserva_erp($1,'x')", [id]),
      { code: "22023" },
    );
    await db.query("select public.liberar_reserva_erp($1,'Cliente desiste')", [
      id,
    ]);
    await vender("RS-PASTILLA", "1", "118");

    // Nadie escribe la tabla directamente.
    await assert.rejects(
      db.query("update public.reservas_stock_erp set estado='liberada'"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

test("PT-04.1: la venta de una cotización de mostrador consume la reserva y descuenta una sola vez", async () => {
  const { db, como, uno, filas, linea, aprobada, reservas, saldo } =
    await base();
  try {
    const cot = await aprobada([
      {
        producto_id: null,
        tipo: null,
        descripcion: "Instalación ficticia",
        unidad: "SERV",
        cantidad: "1",
        precio: "59.00",
        descuento: "0",
        afectacion: "gravado",
      },
      linea("RS-FILTRO", "2", "23.60"),
    ]);
    const venta = await uno<string>(
      "select public.convertir_cotizacion($1)::text as r",
      [cot],
    );
    assert.equal(await saldo("RS-FILTRO"), "3");
    assert.deepEqual(
      (await reservas(cot)).map((r) => r.estado),
      ["consumida"],
    );
    await como("admin");
    assert.deepEqual(
      await filas(
        "select i.producto_id, i.almacen, c.costo_total::text as costo from public.ventas_taller_items i join public.costos_venta_erp c on c.id=i.id where i.venta_id=$1 order by i.orden",
        [venta],
      ),
      [
        { producto_id: null, almacen: null, costo: "0.00" },
        { producto_id: "RS-FILTRO", almacen: "ALM01", costo: "20.00" },
      ],
    );
    await db.exec("reset role");
    assert.equal(
      await uno<string>(
        "select string_agg(tipo || ':' || tipo_sunat || ':' || trim_scale(variacion), ',') as r from public.movimientos_stock_erp where referencia=$1",
        [venta],
      ),
      "venta:01:-2",
    );

    // Anular la venta devuelve el stock y la cotización aprobada reserva de nuevo.
    await como("admin");
    await db.query(
      "select public.anular_venta_mostrador($1,'Error de registro')",
      [venta],
    );
    assert.equal(await saldo("RS-FILTRO"), "5");
    assert.deepEqual(
      (await reservas(cot)).map((r) => r.estado),
      ["consumida", "activa"],
    );
  } finally {
    await db.close();
  }
});

test("PT-04.1: la reserva de taller va a la orden y se libera al cancelarla o al retirar sin trabajo", async () => {
  const { db, como, ingresar, orden, linea, aprobada, reservas } = await base();
  try {
    const visita = await ingresar();
    const ot = await orden(visita);
    const cot = await aprobada([linea("RS-FILTRO", "2", "23.60")], visita);
    assert.deepEqual(await reservas(cot), [
      {
        producto_id: "RS-FILTRO",
        almacen: "ALM01",
        cantidad: "2",
        estado: "activa",
        orden: ot,
      },
    ]);
    await como("admin");
    await db.query("select public.cancelar_ot($1,'Cliente desiste')", [ot]);
    assert.deepEqual(
      (await reservas(cot)).map((r) => r.estado),
      ["liberada"],
    );

    const visita2 = await ingresar();
    const cot2 = await aprobada([linea("RS-FILTRO", "1", "23.60")], visita2);
    assert.equal((await reservas(cot2))[0].estado, "activa");
    await como("vendedor");
    await db.query(
      "select public.retirar_sin_trabajo($1,'Solo consulta',1001,'{}'::jsonb)",
      [visita2],
    );
    assert.equal((await reservas(cot2))[0].estado, "liberada");
  } finally {
    await db.close();
  }
});

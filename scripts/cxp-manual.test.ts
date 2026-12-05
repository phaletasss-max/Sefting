import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";

// Acreedores, proveedores, productos y montos ficticios.

const hoyLima = "(now() at time zone 'America/Lima')::date";

test("la CxP manual se registra con vencimiento, se paga y se anula sin borrar", async () => {
  const { db, usar } = await baseErp();
  const [alquiler, luz, pago1, pago2, pago3] = [
    "00000000-0000-4000-8000-000000003401",
    "00000000-0000-4000-8000-000000003402",
    "00000000-0000-4000-8000-000000003403",
    "00000000-0000-4000-8000-000000003404",
    "00000000-0000-4000-8000-000000003405",
  ];
  const registrar = (
    id: string,
    acreedor: string | null,
    total: string,
    vence = `${hoyLima} + 15`,
    proveedor: string | null = null,
  ) =>
    db.query(
      `select public.registrar_cxp_manual($1,$2,$3,'Alquiler ficticio del local','R-001',${hoyLima},${vence},$4::numeric)`,
      [id, proveedor, acreedor, total],
    );
  const pagar = (
    id: string,
    cxp: string,
    importe: string,
    medio = "transferencia",
  ) =>
    db.query("select public.pagar_cxp_manual($1,$2,$3::numeric,$4,null)", [
      id,
      cxp,
      importe,
      medio,
    ]);
  const saldo = async (id: string) => {
    await db.exec("reset role");
    return (
      await db.query<{ saldo: string; pagado: string }>(
        "select saldo::text, pagado::text from public.resumen_cxp_manual_erp where id = $1",
        [id],
      )
    ).rows[0];
  };
  try {
    await usar("admin");
    await registrar(alquiler, "Arrendador Ficticio", "1200.00");
    // Reintento idéntico: no duplica.
    await registrar(alquiler, "Arrendador Ficticio", "1200.00");
    await assert.rejects(
      registrar(alquiler, "Otro Acreedor", "1200.00"),
      /ya se usó para otra cuenta/,
    );
    await assert.rejects(registrar(luz, "X", "10"), /Escribe el acreedor/);
    await assert.rejects(
      registrar(luz, "Empresa Eléctrica Ficticia", "0"),
      /El total debe ser mayor que cero/,
    );
    await assert.rejects(
      registrar(luz, "Empresa Eléctrica Ficticia", "10.001"),
      /hasta dos decimales/,
    );
    await assert.rejects(
      registrar(luz, "Empresa Eléctrica Ficticia", "10", `${hoyLima} - 1`),
      /vencimiento no puede ser anterior/,
    );
    await assert.rejects(
      registrar(
        luz,
        null,
        "10",
        undefined,
        "00000000-0000-4000-8000-000000003499",
      ),
      /Proveedor no encontrado/,
    );
    await registrar(luz, "Empresa Eléctrica Ficticia", "80.50");

    for (const rol of ["caja", "vendedor", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        registrar("00000000-0000-4000-8000-000000003409", "Acreedor X", "5"),
        /Acceso denegado/,
      );
    }

    // Caja paga por transferencia; el vendedor no.
    await usar("caja");
    await pagar(pago1, alquiler, "500");
    await pagar(pago1, alquiler, "500");
    await assert.rejects(pagar(pago2, alquiler, "700.01"), /excede el saldo/);
    await assert.rejects(pagar(pago2, alquiler, "-1"), /Pago inválido/);
    await usar("vendedor");
    await assert.rejects(pagar(pago2, alquiler, "100"), /Acceso denegado/);
    assert.equal((await saldo(alquiler)).saldo, "700.00");

    // Efectivo con turno abierto: sale de la caja.
    await usar("caja");
    await db.query(
      "select public.abrir_turno_caja('00000000-0000-4000-8000-000000003410',800)",
    );
    await pagar(pago2, alquiler, "700", "efectivo");
    await db.exec("reset role");
    const movimiento = await db.query<{ tipo: string; importe: string }>(
      `select m.tipo, m.importe::text from public.pagos_cxp_manual_erp p
       join public.caja_movimientos m on m.id = p.movimiento_caja_id where p.id = $1`,
      [pago2],
    );
    assert.deepEqual(movimiento.rows, [{ tipo: "retiro", importe: "700.00" }]);
    assert.deepEqual(await saldo(alquiler), {
      saldo: "0.00",
      pagado: "1200.00",
    });

    // Anulación: con pagos no; sin pagos sí, y queda registrada.
    await usar("admin");
    await assert.rejects(
      db.query("select public.anular_cxp_manual($1,'Error de registro')", [
        alquiler,
      ]),
      /ya tiene pagos/,
    );
    await assert.rejects(
      db.query("select public.anular_cxp_manual($1,'x')", [luz]),
      /motivo/,
    );
    await usar("caja");
    await assert.rejects(
      db.query("select public.anular_cxp_manual($1,'Duplicada')", [luz]),
      /Acceso denegado/,
    );
    await usar("admin");
    await db.query("select public.anular_cxp_manual($1,'Duplicada')", [luz]);
    await usar("caja");
    await assert.rejects(pagar(pago3, luz, "10"), /anulada/);
    assert.equal((await saldo(luz)).saldo, "0.00");

    // Lectura: caja ve las cuentas, el vendedor no; nadie escribe directo.
    await usar("caja");
    assert.equal(
      (await db.query("select id from public.resumen_cxp_manual_erp")).rows
        .length,
      2,
    );
    await usar("vendedor");
    assert.equal(
      (await db.query("select id from public.cxp_manual_erp")).rows.length,
      0,
    );
    await usar("admin");
    await assert.rejects(
      db.query("delete from public.cxp_manual_erp where id = $1", [luz]),
      /permission denied/,
    );
    await db.exec("reset role");
    const auditoria = await db.query<{ n: number }>(
      "select count(*)::int as n from public.auditoria where tabla in ('cxp_manual_erp','pagos_cxp_manual_erp')",
    );
    assert.ok(auditoria.rows[0].n >= 4);
  } finally {
    await db.close();
  }
});

test("el historial muestra el último costo por proveedor de cada producto", async () => {
  const { db, usar } = await baseErp();
  const [prov1, prov2] = [
    "00000000-0000-4000-8000-000000003421",
    "00000000-0000-4000-8000-000000003422",
  ];
  const compras = [
    "00000000-0000-4000-8000-000000003423",
    "00000000-0000-4000-8000-000000003424",
    "00000000-0000-4000-8000-000000003425",
    "00000000-0000-4000-8000-000000003426",
  ];
  const comprar = async (
    id: string,
    proveedor: string,
    costo: string,
    recibir = true,
  ) => {
    await db.query("select public.crear_compra_erp($1,$2,$3)", [
      id,
      proveedor,
      JSON.stringify([
        { producto: "P-01", almacen: "central", cantidad: "1", costo },
      ]),
    ]);
    await db.query("select public.enviar_compra_aprobacion($1)", [id]);
    await db.query("select public.aprobar_compra_erp($1)", [id]);
    if (recibir)
      await db.query("select public.recibir_compra_erp($1::uuid,$2,null)", [
        id,
        `F001-${id.slice(-4)}`,
      ]);
  };
  try {
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista)
      values ('P-01','Filtro ficticio','Categoría','Prueba','','UND','almacenable',true,10);
      insert into public.existencias values ('ST-1','P-01','central',0);
    `);
    await usar("admin");
    await db.query(
      "select public.crear_proveedor_erp($1,'Proveedor Uno Ficticio',null,null)",
      [prov1],
    );
    await db.query(
      "select public.crear_proveedor_erp($1,'Proveedor Dos Ficticio',null,null)",
      [prov2],
    );
    await comprar(compras[0], prov1, "10");
    await comprar(compras[1], prov1, "12.50");
    await comprar(compras[2], prov2, "11");
    // Una orden sin recibir no cuenta como costo.
    await comprar(compras[3], prov2, "9", false);

    const { rows } = await db.query<{ h: Array<Record<string, unknown>> }>(
      "select public.historial_costos_erp(array['P-01','P-99']) as h",
    );
    const porProveedor = Object.fromEntries(
      rows[0].h.map((item) => [item.proveedor, [item.costo, item.compras]]),
    );
    assert.deepEqual(porProveedor, {
      "Proveedor Uno Ficticio": [12.5, 2],
      "Proveedor Dos Ficticio": [11, 1],
    });

    await usar("caja");
    await assert.rejects(
      db.query("select public.historial_costos_erp(array['P-01'])"),
      /Acceso denegado/,
    );
    await usar("admin");
    await assert.rejects(
      db.query(
        "select public.historial_costos_erp(array(select 'P-' || g from generate_series(1,101) g))",
      ),
      /hasta 100 productos/,
    );
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp } from "./erp-prueba-fixture.ts";

// Bancos, cuentas, ventas e importes ficticios.
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const hace = (dias: number) =>
  new Date(Date.now() - 5 * 3600_000 - dias * 86400_000)
    .toISOString()
    .slice(0, 10);

test("un depósito sale de la caja y entra a la cuenta; cobros, pagos y conciliación (PT-10.3)", async () => {
  const { db, usar } = await baseErp();
  const cuentaA = id(7301);
  const cuentaB = id(7302);
  const guardar = (cuenta: string, datos: object) =>
    db.query("select public.guardar_cuenta_bancaria($1,$2::jsonb)", [
      cuenta,
      JSON.stringify(datos),
    ]);
  const datosA = {
    banco: "Banco Ficticio Uno",
    nombre: "Cuenta corriente principal",
    numero: "000-0000000-0-01",
    cci: "00000000000000000001",
    saldo_inicial: "1000",
    fecha_saldo_inicial: hace(10),
    medios_cobro: ["transferencia", "yape"],
  };
  const saldo = async (cuenta: string) => {
    await usar("admin");
    return (
      await db.query<{ saldo: string }>(
        "select saldo::text from public.resumen_cuentas_bancarias where id=$1",
        [cuenta],
      )
    ).rows[0].saldo;
  };
  try {
    // Alta de cuentas: solo admin, con validaciones.
    await usar("caja");
    await assert.rejects(guardar(cuentaA, datosA), /Acceso denegado/);
    await usar("admin");
    await assert.rejects(guardar(cuentaA, { ...datosA, cci: "123" }), /CCI/);
    await assert.rejects(
      guardar(cuentaA, { ...datosA, fecha_saldo_inicial: "2999-01-01" }),
      /futura/,
    );
    await assert.rejects(
      guardar(cuentaA, { ...datosA, medios_cobro: ["efectivo"] }),
      /Solo transferencia/,
    );
    await guardar(cuentaA, datosA);
    await guardar(cuentaA, datosA); // reintento: edición sin cambios
    await assert.rejects(
      guardar(cuentaB, {
        ...datosA,
        banco: "Banco Ficticio Dos",
        numero: "11111111",
        cci: null,
        medios_cobro: ["yape"],
      }),
      /ya llegan a la cuenta/,
    );
    await guardar(cuentaB, {
      banco: "Banco Ficticio Dos",
      nombre: "Cuenta de ahorros",
      numero: "11111111",
      saldo_inicial: "0",
      fecha_saldo_inicial: hace(10),
      medios_cobro: ["plin"],
    });

    // Depósito desde caja: retiro del turno + ingreso a la cuenta.
    await usar("caja");
    const turno = id(7310);
    await db.query("select public.abrir_turno_caja($1,500)", [turno]);
    const depositar = (n: number, importe: number, op: string | null) =>
      db.query("select public.depositar_caja_banco($1,$2,$3,$4,$5)", [
        id(n),
        turno,
        cuentaA,
        importe,
        op,
      ]);
    await assert.rejects(depositar(7311, 200, null), /número de operación/);
    await assert.rejects(depositar(7311, 600, "DEP-1"), /excede el efectivo/);
    await depositar(7311, 200, "DEP-1");
    await depositar(7311, 200, "DEP-1"); // reintento idéntico
    const esperado = await db.query<{ e: string }>(
      "select efectivo_esperado::text as e from public.resumen_turnos_caja where id=$1",
      [turno],
    );
    assert.equal(esperado.rows[0].e, "300.00");
    // Caja ve las cuentas para depositar, pero no los movimientos ni saldos.
    assert.equal(
      (await db.query("select id from public.cuentas_bancarias")).rows.length,
      2,
    );
    assert.equal(
      (await db.query("select id from public.movimientos_bancarios")).rows
        .length,
      0,
    );
    await assert.rejects(
      db.query(
        "select public.registrar_movimiento_banco($1,$2,'ingreso',current_date,10,'Prueba',null)",
        [id(7312), cuentaA],
      ),
      /Acceso denegado/,
    );
    assert.equal(await saldo(cuentaA), "1200.00");

    // Cobros: Yape va solo a A, Plin a B; tarjeta queda pendiente y se vincula.
    await db.exec("reset role");
    await db.exec(`
      insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
      values ('BN-1','Filtro de prueba','Filtros','Prueba','','UND','almacenable',true,10,50);
      insert into public.existencias values ('BN-E1','BN-1','ALM01',10);
    `);
    const venta = id(7320);
    await usar("vendedor");
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      venta,
      JSON.stringify([
        { producto: "BN-1", almacen: "ALM01", cantidad: "4", precio: "50" },
      ]),
    ]);
    await usar("caja");
    const cobrar = (n: number, importe: number, medio: string, ref: string) =>
      db.query("select public.registrar_cobro_taller($1,$2,$3,$4,$5)", [
        id(n),
        venta,
        importe,
        medio,
        ref,
      ]);
    await cobrar(7321, 50, "yape", "YP-1");
    await cobrar(7322, 30, "plin", "PL-1");
    await cobrar(7323, 20, "tarjeta", "VOUCHER-1");
    assert.equal(await saldo(cuentaA), "1250.00");
    assert.equal(await saldo(cuentaB), "30.00");
    const pendientes = await db.query<{ origen: string; id: string }>(
      "select origen, id from public.operaciones_banco_pendientes",
    );
    assert.deepEqual(pendientes.rows, [{ origen: "cobro", id: id(7323) }]);
    const vincular = (n: number) =>
      db.query("select public.vincular_operacion_banco($1,$2,'cobro',$3)", [
        id(n),
        cuentaA,
        id(7323),
      ]);
    await vincular(7324);
    await vincular(7324);
    await assert.rejects(vincular(7325), /ya está en una cuenta/);
    assert.equal(await saldo(cuentaA), "1270.00");

    // Movimiento manual y anulación con motivo.
    await db.query(
      "select public.registrar_movimiento_banco($1,$2,'egreso',$3::date,5,'Comisión de mantenimiento',null)",
      [id(7330), cuentaA, hace(0)],
    );
    assert.equal(await saldo(cuentaA), "1265.00");
    await assert.rejects(
      db.query("select public.anular_movimiento_banco($1,'Error')", [id(7311)]),
      /depósito desde caja no se anula/,
    );
    await assert.rejects(
      db.query("select public.anular_movimiento_banco($1,'x')", [id(7330)]),
      /motivo/,
    );
    await db.query(
      "select public.anular_movimiento_banco($1,'Comisión duplicada')",
      [id(7330)],
    );
    assert.equal(await saldo(cuentaA), "1270.00");
    // El saldo inicial ya no se cambia con movimientos.
    await assert.rejects(
      guardar(cuentaA, { ...datosA, saldo_inicial: "900" }),
      /no se cambian/,
    );

    // Conciliación del mes: la diferencia exige observación; la nueva reemplaza a la anterior.
    const mes = hace(0).slice(0, 8) + "01";
    const conciliar = (n: number, extracto: number, obs: string | null) =>
      db.query(
        "select public.registrar_conciliacion_banco($1,$2,$3::date,$4,$5)",
        [id(n), cuentaA, mes, extracto, obs],
      );
    await conciliar(7340, 1270, null);
    await assert.rejects(conciliar(7341, 1260, null), /escribe la observación/);
    await conciliar(7341, 1260, "Cargo del banco por registrar");
    const conciliaciones = await db.query(
      "select saldo_sistema::text, diferencia::text, reemplazada is not null as reemplazada from public.conciliaciones_bancarias order by registrada, id",
    );
    assert.deepEqual(conciliaciones.rows, [
      { saldo_sistema: "1270.00", diferencia: "0.00", reemplazada: true },
      { saldo_sistema: "1270.00", diferencia: "-10.00", reemplazada: false },
    ]);
    await db.query("select public.marcar_movimiento_conciliado($1,true)", [
      id(7311),
    ]);

    // Devolver la venta saca de cada cuenta lo que había entrado.
    await usar("caja");
    await db.query(
      "select public.devolver_venta_mostrador($1,'Devolución de prueba',$2::jsonb)",
      [
        venta,
        JSON.stringify({
          [id(7321)]: "DEV-1",
          [id(7322)]: "DEV-2",
          [id(7323)]: "DEV-3",
        }),
      ],
    );
    assert.equal(await saldo(cuentaA), "1200.00");
    assert.equal(await saldo(cuentaB), "0.00");

    // Sin escritura directa y con auditoría.
    await assert.rejects(
      db.query("delete from public.movimientos_bancarios"),
      /permission denied/,
    );
    await db.exec("reset role");
    const auditoria = await db.query<{ n: number }>(
      "select count(*)::int as n from public.auditoria where tabla in ('cuentas_bancarias','movimientos_bancarios','conciliaciones_bancarias')",
    );
    assert.ok(auditoria.rows[0].n >= 14);
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";

// Clientes, proveedores e importes ficticios. El mes elegido ya terminó.
type Fila = {
  asiento: number;
  origen: string;
  origen_id: string;
  cuenta: string;
  debe: number;
  haber: number;
};
type Control = { clave: string; estado: string; cantidad: number };

test("la contabilidad arma asientos cuadrados, clasifica, controla y cierra el mes", async () => {
  const { db, usar } = await baseErp();
  const admin = usuariosPrueba.admin;
  const uno = async <T>(sql: string, p: unknown[] = []) =>
    (await db.query<{ r: T }>(sql, p)).rows[0].r;
  const diario = (p: string) =>
    uno<{ filas: Fila[]; debe: number; haber: number; cerrado: boolean }>(
      "select public.libro_diario_erp($1,$1) as r",
      [p],
    );
  const control = async (p: string) => {
    const r = await uno<{ controles: Control[] }>(
      "select public.control_contable_erp($1) as r",
      [p],
    );
    return Object.fromEntries(r.controles.map((c) => [c.clave, c]));
  };
  const saldos = (filas: Fila[], id?: string, origen?: string) => {
    const s: Record<string, number> = {};
    for (const f of filas)
      if ((!id || f.origen_id === id) && (!origen || f.origen === origen))
        s[f.cuenta] =
          Math.round(((s[f.cuenta] ?? 0) + f.debe - f.haber) * 100) / 100;
    return s;
  };
  const ids = () => randomUUID();
  const [venta, anulada, dolares, cobroB, cobroD, compra, sinDoc] = [
    ids(),
    ids(),
    ids(),
    ids(),
    ids(),
    ids(),
    ids(),
  ];
  const [cxp, luz, retiro, banco, egreso, proveedor, turno] = [
    ids(),
    ids(),
    ids(),
    ids(),
    ids(),
    ids(),
    ids(),
  ];
  const cpe = ids();
  const mes = "2026-03";
  const t = (dia: string) =>
    `timestamp '${mes}-${dia} 12:00' at time zone 'America/Lima'`;
  try {
    await usar("admin");
    await db.query(
      "select public.cambiar_regimen_tributario('RMT', date '2026-01-01', 'Inicio de actividades', true)",
    );
    // Las reglas de cada operación (turno abierto, saldos…) tienen sus propios tests.
    await db.exec(`
      reset role; set session_replication_role = replica;
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        ('${venta}','Empresa Ficticia SAC','20000000011',100,18,${t("02")},'${admin}','[]');
      insert into public.ventas_taller(id,cliente,subtotal,igv,registrada,registrada_por,solicitud_mostrador,anulada,anulada_por,motivo_anulacion) values
        ('${anulada}','Persona Ficticia',50,9,${t("03")},'${admin}','[]',timestamp '2026-04-02 12:00' at time zone 'America/Lima','${admin}','Cliente desistió');
      insert into public.ventas_taller(id,cliente,subtotal,igv,registrada,registrada_por,solicitud_mostrador,moneda,tipo_cambio,fuente_tipo_cambio,fecha_tipo_cambio,total_moneda) values
        ('${dolares}','Cliente Dólar',100,18,${t("04")},'${admin}','[]','USD',4,'SBS',date '2026-03-04',29.5);
      insert into public.ventas_taller_items(venta_id,orden,tipo,descripcion,cantidad,precio_unitario) values
        ('${venta}',1,'servicio','Afinamiento',1,60),('${venta}',2,'repuesto','Filtro',1,40),
        ('${anulada}',1,'servicio','Revisión',1,50),('${dolares}',1,'servicio','Cambio de aceite',1,100);
      insert into public.ventas_taller_cobros(id,venta_id,importe,medio,referencia,registrado,registrado_por) values
        ('${cobroB}','${venta}',118,'transferencia','OP-1',${t("05")},'${admin}');
      insert into public.ventas_taller_cobros(id,venta_id,importe,medio,registrado,registrado_por,moneda,importe_moneda,tipo_cambio,fuente_tipo_cambio,recibido_pen,diferencia_cambio) values
        ('${cobroD}','${dolares}',118,'efectivo',${t("06")},'${admin}','USD',29.5,3.9,'SBS',115.05,-2.95);
      insert into public.proveedores_erp(id,nombre,ruc,creado_por) values ('${proveedor}','Proveedor Ficticio SAC','20000000099','${admin}');
      insert into public.compras_erp(id,proveedor_id,proveedor_nombre,total,creada_por,recibida_en,recibida_por,referencia_proveedor) values
        ('${compra}','${proveedor}','Proveedor Ficticio SAC',236,'${admin}',${t("01")},'${admin}','F001-123'),
        ('${sinDoc}','${proveedor}','Proveedor Ficticio SAC',50,'${admin}',${t("01")},'${admin}',null);
      insert into public.cxp_manual_erp(id,acreedor,concepto,emitida,vence,total,registrada_por) values
        ('${cxp}','Inmobiliaria Ficticia','Alquiler del local',date '2026-03-01',date '2026-03-10',590,'${admin}'),
        ('${luz}','Eléctrica Ficticia','Consumo de marzo',date '2026-03-20',date '2026-03-30',118,'${admin}');
      insert into public.caja_turnos(id,operador_id,apertura,abierta,cerrada,cerrada_por,efectivo_esperado_cierre,efectivo_contado) values
        ('${turno}','${admin}',0,${t("01")},${t("28")},'${admin}',95.05,95.05);
      insert into public.caja_movimientos(id,turno_id,tipo,importe,concepto,registrado,registrado_por) values
        ('${retiro}','${turno}','retiro',20,'Compra de escobas',${t("07")},'${admin}');
      insert into public.cuentas_bancarias(id,banco,nombre,numero,moneda,saldo_inicial,fecha_saldo_inicial,creada_por) values
        ('${banco}','Banco Ficticio','Principal','0000-1111','PEN',1000,date '2026-03-01','${admin}');
      insert into public.movimientos_bancarios(id,cuenta_id,fecha,tipo,naturaleza,importe,concepto,cobro_id,registrado_por) values
        ('${ids()}','${banco}',date '2026-03-05','cobro','ingreso',118,'Cobro de venta','${cobroB}','${admin}');
      insert into public.movimientos_bancarios(id,cuenta_id,fecha,tipo,naturaleza,importe,concepto,registrado_por) values
        ('${egreso}','${banco}',date '2026-03-31','egreso','egreso',10,'Comisión bancaria de marzo','${admin}');
      insert into public.movimientos_stock_erp(producto_id,almacen,variacion,tipo,referencia,registrado,registrado_por,fecha,tipo_sunat,
        costo_unitario,costo_total,saldo_cantidad,costo_promedio,saldo_valor,costo_manual) values
        ('P-1','PRINCIPAL',-2,'venta','${venta}',${t("02")},'${admin}',${t("02")},'01',11.8,23.6,8,11.8,94.4,false);
      insert into public.cpe_ventas_erp(id,venta_id,ambiente,tipo,serie,numero,fecha_emision,documento,receptor,direccion,estado,creado_por) values
        ('${cpe}','${venta}','produccion','factura','F001',25,date '2026-03-02','20000000011','Empresa Ficticia SAC','Calle Ficticia 1','aceptado','${admin}');
      insert into public.notas_credito_parciales_erp(solicitud_id,venta_id,cpe_id,ambiente,tipo_afectado,serie,numero,motivo,base,igv,total,partidas,estado,fecha_emision,creado_por) values
        ('${ids()}','${venta}','${cpe}','produccion','factura','FC01',7,'Devolución de un filtro',10,1.8,11.8,'[{}]','aceptado',date '2026-03-20','${admin}');
      set session_replication_role = origin;
    `);

    await usar("caja");
    await assert.rejects(diario(mes), /Acceso denegado/);
    await assert.rejects(
      db.query("select public.cerrar_periodo_contable_erp($1)", [mes]),
      /Acceso denegado/,
    );
    assert.equal(
      (await db.query("select 1 from public.cuentas_contables")).rows.length,
      0,
    );

    await usar("admin");
    let d = await diario(mes);
    assert.equal(d.debe, d.haber);
    const porAsiento = new Map<number, number>();
    for (const f of d.filas)
      porAsiento.set(
        f.asiento,
        (porAsiento.get(f.asiento) ?? 0) + f.debe - f.haber,
      );
    for (const [n, s] of porAsiento)
      assert.ok(Math.abs(s) < 0.001, `Asiento ${n} descuadrado`);

    assert.deepEqual(saldos(d.filas, venta, "venta"), {
      "1212": 118,
      "40111": -18,
      "7011": -40,
      "7041": -60,
    });
    // El Registro de Ventas resta la nota de crédito parcial.
    const registro = await uno<{
      total: number;
      filas: { tipo: string; total: number; nota_credito: string | null }[];
    }>("select public.registro_ventas_erp($1) as r", [mes]);
    assert.deepEqual(
      registro.filas.map((f) => [f.tipo, f.total, f.nota_credito]),
      [
        ["01", 118, "FC01-7"],
        ["07", -11.8, null],
      ],
    );
    assert.equal(registro.total, 106.2);
    // El kardex lleva IGV: 23.60 equivale a 20.00 de costo.
    assert.deepEqual(saldos(d.filas, venta, "inventario"), {
      "2011": -20,
      "6911": 20,
    });
    // Cobro en dólares: caja recibe menos de lo que vale en libros.
    assert.deepEqual(saldos(d.filas, cobroD), {
      "1011": 115.05,
      "1212": -118,
      "676": 2.95,
    });
    // La transferencia pasa por tránsito y queda en el banco.
    const total = saldos(d.filas);
    assert.equal(total["1031"], 0);
    assert.equal(total["1041"], 1108);
    // IGV de compras solo con comprobante.
    assert.deepEqual(saldos(d.filas, compra), {
      "6011": 200,
      "40111": 36,
      "4212": -236,
      "2011": 200,
      "6111": -200,
    });
    assert.equal(saldos(d.filas, sinDoc)["40111"], undefined);
    // Reglas por palabra y cuenta transitoria.
    assert.equal(saldos(d.filas, cxp)["635"], 590);
    assert.equal(saldos(d.filas, egreso)["639"], 10);
    assert.equal(saldos(d.filas, luz)["1699"], 118);
    assert.equal(saldos(d.filas, retiro)["1699"], 20);

    let c = await control(mes);
    assert.equal(c.asientos_cuadrados.estado, "ok");
    assert.equal(c.por_clasificar.estado, "bloqueo");
    assert.equal(c.por_clasificar.cantidad, 2);
    assert.equal(c.ventas_sin_comprobante.estado, "aviso");
    assert.equal(c.compras_sin_comprobante.cantidad, 1);
    assert.equal(c.bancos_sin_conciliar.cantidad, 1);
    await assert.rejects(
      db.query("select public.cerrar_periodo_contable_erp($1)", [mes]),
      /Resuelve los puntos/,
    );

    const clasificar = (
      origen: string,
      id: string,
      cuenta: string,
      igv = false,
    ) =>
      db.query("select public.clasificar_operacion_erp($1,$2,$3,$4)", [
        origen,
        id,
        cuenta,
        igv,
      ]);
    await assert.rejects(clasificar("cxp", luz, "99999"), /no existe/);
    await clasificar("cxp", luz, "636", true);
    await clasificar("caja", retiro, "656");
    d = await diario(mes);
    assert.deepEqual(saldos(d.filas, luz), {
      "636": 100,
      "40111": 18,
      "4212": -118,
    });

    // Asiento manual: valida el cuadre y no se duplica al reenviar.
    const manual = ids();
    const registrar = (id: string, fecha: string, lineas: unknown) =>
      db.query(
        "select public.registrar_asiento_manual_erp($1,$2,'depreciacion','Depreciación de marzo',$3::jsonb)",
        [id, fecha, JSON.stringify(lineas)],
      );
    const lineas = [
      { cuenta: "681", debe: "100.00", haber: "0" },
      { cuenta: "395", debe: "0", haber: "100.00" },
    ];
    await assert.rejects(
      registrar(manual, "2026-03-31", [
        lineas[0],
        { ...lineas[1], haber: "90" },
      ]),
      /no cuadra/,
    );
    await registrar(manual, "2026-03-31", lineas);
    await registrar(manual, "2026-03-31", lineas);
    await assert.rejects(
      registrar(manual, "2026-03-31", [
        { ...lineas[0], debe: "50" },
        { ...lineas[1], haber: "50" },
      ]),
      /otro asiento/,
    );
    const errado = ids();
    await registrar(errado, "2026-03-31", lineas);
    await db.query("select public.anular_asiento_manual_erp($1,'Duplicado')", [
      errado,
    ]);

    const ef = await uno<{
      resultados: { cuenta: string; mes: number }[];
      situacion: { saldo: number }[];
      resultado_anio: number;
      resultado_anteriores: number;
    }>("select public.estados_financieros_erp($1) as r", [mes]);
    // Activo − pasivo − patrimonio = resultado.
    const situacion = ef.situacion.reduce((s, f) => s + f.saldo, 0);
    assert.ok(
      Math.abs(situacion - ef.resultado_anio - ef.resultado_anteriores) < 0.005,
    );
    assert.equal(ef.resultados.find((f) => f.cuenta === "681")?.mes, -100);

    const bc = await uno<{ filas: { final: number }[] }>(
      "select public.balance_comprobacion_erp($1,$1) as r",
      [mes],
    );
    assert.ok(Math.abs(bc.filas.reduce((s, f) => s + f.final, 0)) < 0.005);
    const mayor = await uno<{ filas: { saldo: number }[] }>(
      "select public.libro_mayor_erp('1041',$1,$1) as r",
      [mes],
    );
    assert.equal(mayor.filas.at(-1)?.saldo, 1108);

    // Cierre: la copia no cambia aunque cambie la configuración.
    const antes = (await diario(mes)).filas;
    assert.equal(
      await uno<number>("select public.cerrar_periodo_contable_erp($1) as r", [
        mes,
      ]),
      antes.length,
    );
    await db.query(
      "select public.asignar_cuenta_operacion_erp('venta_servicios','759')",
    );
    const cerrado = await diario(mes);
    assert.equal(cerrado.cerrado, true);
    assert.deepEqual(cerrado.filas, antes);
    c = await control(mes);
    assert.equal(c.cambios_tras_cierre.estado, "aviso");
    await db.query(
      "select public.asignar_cuenta_operacion_erp('venta_servicios','7041')",
    );
    c = await control(mes);
    assert.equal(c.cambios_tras_cierre.estado, "ok");
    await assert.rejects(
      registrar(ids(), "2026-03-15", lineas),
      /está cerrado/,
    );
    await assert.rejects(
      db.query("select public.anular_asiento_manual_erp($1,'Error')", [manual]),
      /periodo cerrado/,
    );
    await assert.rejects(clasificar("caja", retiro, "659"), /está cerrado/);

    // La anulación de abril revierte en abril la venta de marzo.
    assert.deepEqual(saldos((await diario("2026-04")).filas, anulada), {
      "7041": 50,
      "40111": 9,
      "1212": -59,
    });
    // Al año siguiente el resultado pasa a acumulados y el balance sigue cuadrando.
    const siguiente = await uno<{
      filas: { cuenta: string; inicial: number }[];
    }>("select public.balance_comprobacion_erp('2027-01','2027-01') as r");
    assert.ok(siguiente.filas.every((f) => !/^[678]/.test(f.cuenta)));
    assert.ok(
      Math.abs(siguiente.filas.reduce((s, f) => s + f.inicial, 0)) < 0.005,
    );

    await assert.rejects(
      db.query("select public.reabrir_periodo_contable_erp('2026-02','Error')"),
      /último mes cerrado/,
    );
    await db.query(
      "select public.reabrir_periodo_contable_erp($1,'Corrección del contador')",
      [mes],
    );
    assert.equal((await diario(mes)).cerrado, false);
    await db.query("select public.cerrar_periodo_contable_erp($1)", [mes]);
  } finally {
    await db.close();
  }
});

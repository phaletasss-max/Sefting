import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { construirCuenta } from "../src/lib/sistema/estado-cuenta.ts";
import { crearBase, denegada, invalida } from "./cobros-fixture.ts";

let base: Awaited<ReturnType<typeof crearBase>>;
before(async () => {
  base = await crearBase();
});
after(async () => {
  await base?.db.close();
});

async function contar(sql: string, parametros: unknown[]) {
  await base.db.exec("reset role");
  return Number(await base.valor<number>(sql, parametros));
}

test("después de fusionar, el cliente conservado tiene todo el historial", async () => {
  // Conservado: vehículo con visita, cotización aprobada y venta.
  const a = await base.ingresarVisita("Cliente conservado", "60606060");
  const cotA = await base.cotizacionAprobada({ visita: a.visita }, "100.00");
  await base.convertir(cotA);

  // Duplicado: vehículo con visita y venta de taller con adelanto, venta de mostrador,
  // saldo a favor y una visita antigua de un vehículo que hoy es de un tercero.
  const b = await base.ingresarVisita("Cliente duplicado", "70707070");
  const cotB = await base.cotizacionAprobada({ visita: b.visita }, "200.00");
  await base.como("caja");
  await base.valor(
    "select public.registrar_adelanto($1, 'cotizacion', $2, 50, 'transferencia', 'OP-1') as dato",
    [randomUUID(), cotB],
  );
  const ventaB = await base.convertir(cotB);
  const ventaMostrador = await base.convertir(
    await base.cotizacionAprobada({ cliente: b.cliente }, "30.00"),
  );
  const cotFavor = await base.cotizacionAprobada(
    { cliente: b.cliente },
    "20.00",
  );
  await base.como("caja");
  const favor = await base.valor<string>(
    "select public.registrar_adelanto($1, 'cotizacion', $2, 20, 'tarjeta', 'V-1') as dato",
    [randomUUID(), cotFavor],
  );
  await base.como("admin");
  await base.db.query(
    "select public.liberar_adelanto($1, 'saldo_favor', 'Queda a cuenta', null)",
    [favor],
  );

  // Tercer vehículo del duplicado: visita cerrada y luego vendido a otra persona.
  await base.como("admin");
  const v3 = await base.valor<string>(
    "select public.registrar_vehiculo($1) as dato",
    [
      {
        cliente_id: b.cliente,
        placa: "FUS003",
        marca: "Marca",
        modelo: "Modelo",
        kilometraje: 10,
      },
    ],
  );
  const visitaV3 = await base.valor<string>(
    "select public.ingresar_visita($1) as dato",
    [{ vehiculo_id: v3, kilometraje: 10 }],
  );
  await base.db.exec("reset role");
  await base.db.query(
    "update public.visitas set salida = now() where id = $1",
    [visitaV3],
  );
  const tercero = await base.ingresarVisita("Comprador ficticio", "80808080");
  await base.como("admin");
  await base.db.query(
    "select public.cambiar_propietario_vehiculo($1, $2, null, 'Compraventa')",
    [v3, tercero.cliente],
  );
  // El duplicado también figura como conductor del vehículo del conservado.
  await base.db.query(
    "select public.vincular_cliente_vehiculo($1, $2, 'conductor', null)",
    [a.vehiculo, b.cliente],
  );

  // Permisos y validaciones.
  await base.como("vendedor");
  await assert.rejects(
    base.db.query("select public.fusionar_clientes($1, $2, 'Duplicado')", [
      a.cliente,
      b.cliente,
    ]),
    denegada,
  );
  await base.como("admin");
  await assert.rejects(
    base.db.query("select public.fusionar_clientes($1, $1, 'Duplicado')", [
      a.cliente,
    ]),
    invalida,
  );
  await assert.rejects(
    base.db.query("select public.fusionar_clientes($1, $2, 'x')", [
      a.cliente,
      b.cliente,
    ]),
    invalida,
  );

  // Candidatos: búsqueda por nombre.
  const candidatos = await base.db.query<{ id: string }>(
    "select id from public.buscar_duplicados_cliente($1, 'duplicado')",
    [a.cliente],
  );
  assert.ok(candidatos.rows.some((c) => c.id === b.cliente));

  const fusion = await base.valor<string>(
    "select public.fusionar_clientes($1, $2, 'Registrado dos veces') as dato",
    [a.cliente, b.cliente],
  );
  // Idempotente.
  assert.equal(
    await base.valor<string>(
      "select public.fusionar_clientes($1, $2, 'Registrado dos veces') as dato",
      [a.cliente, b.cliente],
    ),
    fusion,
  );

  const quedan = (tabla: string, columna = "cliente_id") =>
    contar(`select count(*)::int as dato from ${tabla} where ${columna} = $1`, [
      b.cliente,
    ]);
  for (const tabla of [
    "public.vehiculos",
    "public.visitas",
    "public.ordenes_trabajo",
    "public.actas",
    "public.cotizaciones_erp",
    "public.adelantos_erp",
  ])
    assert.equal(await quedan(tabla), 0, tabla);
  assert.equal(await quedan("public.ventas_taller", "cliente_mostrador_id"), 0);
  assert.equal(await quedan("public.propietarios_vehiculo"), 0);

  // El vehículo vendido sigue siendo del tercero, pero la visita antigua pasa al conservado.
  assert.equal(
    await base.valor<string>(
      "select cliente_id as dato from public.vehiculos where id = $1",
      [v3],
    ),
    tercero.cliente,
  );
  assert.equal(
    await base.valor<string>(
      "select cliente_id as dato from public.visitas where id = $1",
      [visitaV3],
    ),
    a.cliente,
  );
  // El vínculo de conductor duplicado se cerró; el conservado sigue de principal.
  assert.equal(
    await contar(
      "select count(*)::int as dato from public.propietarios_vehiculo where vehiculo_id = $1 and hasta is null",
      [a.vehiculo],
    ),
    1,
  );

  const duplicado = await base.valor<{ activo: boolean; fusionado_en: string }>(
    "select to_jsonb(c) as dato from public.clientes c where id = $1",
    [b.cliente],
  );
  assert.equal(duplicado.activo, false);
  assert.equal(duplicado.fusionado_en, a.cliente);
  const registro = await base.valor<{ movidos: Record<string, number> }>(
    "select to_jsonb(f) as dato from public.fusiones_clientes f where id = $1",
    [fusion],
  );
  assert.equal(registro.movidos.vehiculos, 1);
  assert.equal(registro.movidos.visitas, 2);
  assert.ok(
    (await contar(
      "select count(*)::int as dato from public.auditoria where tabla = 'visitas' and registro_id = $1 and operacion = 'UPDATE'",
      [b.visita],
    )) >= 1,
  );

  // El estado de cuenta del conservado incluye las ventas y el saldo a favor del duplicado.
  await base.como("caja");
  const cuenta = construirCuenta(
    await base.valor(
      "select public.estado_cuenta_cliente($1, null, null) as dato",
      [a.cliente],
    ),
  );
  assert.ok(cuenta);
  assert.equal(cuenta.saldoVentas, (100 + 150 + 30) * 100);
  assert.equal(cuenta.saldoFavor, 2000);
  assert.ok(cuenta.movimientos.some((m) => m.venta_id === ventaB));
  assert.ok(cuenta.movimientos.some((m) => m.venta_id === ventaMostrador));

  // El duplicado no se reactiva ni se usa como destino.
  await base.como("admin");
  await assert.rejects(
    base.db.query(
      "select public.actualizar_cliente($1, 'Cliente duplicado', null, null, true)",
      [b.cliente],
    ),
    invalida,
  );
  await assert.rejects(
    base.db.query("select public.fusionar_clientes($1, $2, 'Al revés')", [
      b.cliente,
      a.cliente,
    ]),
    invalida,
  );
});

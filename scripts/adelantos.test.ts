import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  crearBase,
  denegada,
  invalida,
  lineaServicio,
} from "./cobros-fixture.ts";

let base: Awaited<ReturnType<typeof crearBase>>;

before(async () => {
  base = await crearBase();
});
after(async () => {
  await base?.db.close();
});

async function adelanto(
  origen: "cotizacion" | "orden",
  documento: string,
  importe: string,
  medio = "efectivo",
  id = randomUUID(),
) {
  return base.valor<string>(
    "select public.registrar_adelanto($1, $2, $3, $4, $5, $6) as dato",
    [
      id,
      origen,
      documento,
      importe,
      medio,
      medio === "efectivo" ? null : "OP-77",
    ],
  );
}

async function resumen(id: string) {
  const { rows } = await base.db.query<{
    estado: string;
    aplicado: string;
    disponible: string;
    codigo: string;
  }>(
    "select estado, aplicado, disponible, codigo from public.resumen_adelantos_erp where id = $1",
    [id],
  );
  return rows[0];
}

test("un adelanto de S/ 100 deja la venta de S/ 300 con saldo S/ 200 y la entrega lo respeta", async () => {
  const { visita } = await base.ingresarVisita();
  const cotizacion = await base.cotizacionAprobada({ visita }, "300.00");
  const turno = await base.abrirTurno("caja", "50.00");

  const id = randomUUID();
  await adelanto("cotizacion", cotizacion, "100.00", "efectivo", id);
  // Reintento idempotente
  assert.equal(
    await adelanto("cotizacion", cotizacion, "100.00", "efectivo", id),
    id,
  );

  // Aparece en la caja del día en que se cobró (ingreso de efectivo del turno).
  const caja = await base.valor<{
    ingresos_efectivo: string;
    efectivo_esperado: string;
  }>(
    "select to_jsonb(r) as dato from (select ingresos_efectivo, efectivo_esperado from public.resumen_turnos_caja where id = $1) r",
    [turno],
  );
  assert.equal(Number(caja.ingresos_efectivo), 100);
  assert.equal(Number(caja.efectivo_esperado), 150);
  const a = await base.valor<{
    turno_caja_id: string;
    movimiento_caja_id: string;
  }>("select to_jsonb(a) as dato from public.adelantos_erp a where id = $1", [
    id,
  ]);
  assert.equal(a.turno_caja_id, turno);
  assert.ok(a.movimiento_caja_id);

  // No se puede adelantar más que el total aprobado.
  await base.como("caja");
  await assert.rejects(
    adelanto("cotizacion", cotizacion, "200.01", "tarjeta"),
    invalida,
  );

  const venta = await base.convertir(cotizacion);
  const v = await base.valor<{ total: string; cobrado: string; saldo: string }>(
    "select to_jsonb(r) as dato from (select total, cobrado, saldo from public.resumen_ventas_taller where id = $1) r",
    [venta],
  );
  assert.equal(Number(v.total), 300);
  assert.equal(Number(v.cobrado), 100);
  assert.equal(Number(v.saldo), 200);

  // El cobro aplicado no se vuelve a contar en la caja.
  const cobro = await base.valor<{
    turno_caja_id: string | null;
    referencia: string;
  }>(
    "select to_jsonb(c) as dato from public.ventas_taller_cobros c where venta_id = $1",
    [venta],
  );
  assert.equal(cobro.turno_caja_id, null);
  assert.match(cobro.referencia, /^Adelanto ADL-\d{6}$/);
  const cajaDespues = await base.valor<string>(
    "select efectivo_esperado as dato from public.resumen_turnos_caja where id = $1",
    [turno],
  );
  assert.equal(Number(cajaDespues), 150);
  assert.equal((await resumen(id)).estado, "aplicado");

  // La entrega (PT-20) ve el saldo de S/ 200.
  const entrega = await base.valor<{ saldo: number; habilitada: boolean }>(
    "select public.estado_entrega_erp($1) as dato",
    [visita],
  );
  assert.equal(Number(entrega.saldo), 200);
  assert.equal(entrega.habilitada, false);
  await base.cobrar(venta, "200.00");
  const pagada = await base.valor<{ saldo: number; habilitada: boolean }>(
    "select public.estado_entrega_erp($1) as dato",
    [visita],
  );
  assert.equal(Number(pagada.saldo), 0);
  assert.equal(pagada.habilitada, true);

  // Ya hay venta: el adelanto se rechaza y se pide registrar el cobro.
  await base.como("caja");
  await assert.rejects(
    adelanto("cotizacion", cotizacion, "1.00", "tarjeta"),
    invalida,
  );
});

test("adelanto por orden de trabajo se aplica a la venta de la visita", async () => {
  const { visita } = await base.ingresarVisita(
    "Cliente OT ficticio",
    "87654321",
  );
  const orden = await base.valor<string>(
    "select id as dato from public.ordenes_trabajo where visita_id = $1",
    [visita],
  );
  // Sin cotización aprobada la OT no admite adelanto.
  await base.como("caja");
  await assert.rejects(
    adelanto("orden", orden, "50.00", "transferencia"),
    invalida,
  );

  const cotizacion = await base.cotizacionAprobada({ visita }, "500.00");
  await base.como("caja");
  const id = await adelanto("orden", orden, "120.00", "transferencia");
  const venta = await base.convertir(cotizacion);
  const saldo = await base.valor<string>(
    "select saldo as dato from public.resumen_ventas_taller where id = $1",
    [venta],
  );
  assert.equal(Number(saldo), 380);
  assert.equal((await resumen(id)).estado, "aplicado");
});

test("anulación previa a la venta: devolución en caja o saldo a favor aplicable a otra venta", async () => {
  const { cliente } = await base.ingresarVisita(
    "Cliente mostrador ficticio",
    "20123456789",
  );
  const cot1 = await base.cotizacionAprobada({ cliente }, "80.00");
  await base.abrirTurno("admin", "0");
  const efectivo = await adelanto("cotizacion", cot1, "30.00", "efectivo");
  const tarjeta = await adelanto("cotizacion", cot1, "20.00", "tarjeta");

  // PT-10.4: Yape y Plin se aceptan con su número de operación.
  const cotYape = await base.cotizacionAprobada({ cliente }, "15.00");
  await assert.rejects(
    base.db.query(
      "select public.registrar_adelanto($1, 'cotizacion', $2, 10, 'yape', null)",
      [randomUUID(), cotYape],
    ),
    /número de operación de Yape/,
  );
  const yape = await adelanto("cotizacion", cotYape, "10.00", "yape");
  assert.equal(
    await base.valor<string>(
      "select medio as dato from public.adelantos_erp where id = $1",
      [yape],
    ),
    "yape",
  );

  // Solo el administrador libera adelantos, con motivo.
  await base.como("caja");
  await assert.rejects(
    base.db.query(
      "select public.liberar_adelanto($1, 'devolucion', 'Cliente desiste', null)",
      [efectivo],
    ),
    denegada,
  );
  await base.como("admin");
  await assert.rejects(
    base.db.query(
      "select public.liberar_adelanto($1, 'devolucion', 'x', null)",
      [efectivo],
    ),
    invalida,
  );
  // Devolución con tarjeta exige referencia.
  await assert.rejects(
    base.db.query(
      "select public.liberar_adelanto($1, 'devolucion', 'Cliente desiste', null)",
      [tarjeta],
    ),
    invalida,
  );
  await base.db.query(
    "select public.liberar_adelanto($1, 'devolucion', 'Cliente desiste', null)",
    [efectivo],
  );
  // Idempotente
  await base.db.query(
    "select public.liberar_adelanto($1, 'devolucion', 'Cliente desiste', null)",
    [efectivo],
  );
  const dev = await base.valor<{ estado: string; disponible: string }>(
    "select to_jsonb(r) as dato from (select estado, disponible from public.resumen_adelantos_erp where id = $1) r",
    [efectivo],
  );
  assert.equal(dev.estado, "devuelto");
  assert.equal(Number(dev.disponible), 0);
  const retiros = await base.valor<string>(
    "select retiros_efectivo as dato from public.resumen_turnos_caja where operador_id = $1 and cerrada is null",
    [await base.valor<string>("select auth.uid() as dato")],
  );
  assert.equal(Number(retiros), 30);

  await base.db.query(
    "select public.liberar_adelanto($1, 'saldo_favor', 'Queda a cuenta', null)",
    [tarjeta],
  );
  assert.equal((await resumen(tarjeta)).estado, "saldo_favor");

  // El saldo a favor no se aplica sola a la venta de otra cotización, pero sí a mano.
  const cot2 = await base.cotizacionAprobada({ cliente }, "50.00");
  const venta = await base.convertir(cot2);
  assert.equal(
    Number(
      await base.valor<string>(
        "select saldo as dato from public.resumen_ventas_taller where id = $1",
        [venta],
      ),
    ),
    50,
  );
  await base.como("caja");
  const cobro = await base.valor<string>(
    "select public.aplicar_adelanto($1, $2) as dato",
    [tarjeta, venta],
  );
  assert.equal(
    await base.valor<string>("select public.aplicar_adelanto($1, $2) as dato", [
      tarjeta,
      venta,
    ]),
    cobro,
  );
  assert.equal(
    Number(
      await base.valor<string>(
        "select saldo as dato from public.resumen_ventas_taller where id = $1",
        [venta],
      ),
    ),
    30,
  );
  assert.equal((await resumen(tarjeta)).estado, "aplicado");

  // Un saldo a favor no se aplica a ventas de otro cliente.
  const otro = await base.ingresarVisita("Otro cliente ficticio", "11223344");
  const cot3 = await base.cotizacionAprobada(
    { cliente: otro.cliente },
    "10.00",
  );
  const cot4 = await base.cotizacionAprobada({ cliente }, "10.00");
  await base.como("caja");
  const pendiente = await adelanto(
    "cotizacion",
    cot4,
    "10.00",
    "transferencia",
  );
  await base.como("admin");
  await base.db.query(
    "select public.liberar_adelanto($1, 'saldo_favor', 'Se usará luego', null)",
    [pendiente],
  );
  const ventaOtro = await base.convertir(cot3);
  await base.como("caja");
  await assert.rejects(
    base.db.query("select public.aplicar_adelanto($1, $2)", [
      pendiente,
      ventaOtro,
    ]),
    invalida,
  );
});

test("validaciones y permisos del adelanto", async () => {
  const { cliente } = await base.ingresarVisita(
    "Cliente validaciones",
    "44556677",
  );
  const cot = await base.cotizacionAprobada({ cliente }, "100.00");
  await base.como("vendedor");
  await assert.rejects(
    adelanto("cotizacion", cot, "10.00", "tarjeta"),
    denegada,
  );
  await base.como("mecanico");
  await assert.rejects(
    adelanto("cotizacion", cot, "10.00", "tarjeta"),
    denegada,
  );
  await base.como("caja");
  await assert.rejects(adelanto("cotizacion", cot, "0", "tarjeta"), invalida);
  await assert.rejects(
    adelanto("cotizacion", cot, "10.001", "tarjeta"),
    invalida,
  );
  await assert.rejects(
    adelanto("cotizacion", cot, "10.00", "cheque"),
    invalida,
  );
  // Una cotización en borrador no admite adelantos.
  await base.como("admin");
  const borrador = await base.valor<string>(
    "select public.crear_cotizacion($1, null, $2, null, 7, '', '', $3) as dato",
    [randomUUID(), cliente, [lineaServicio("10.00")]],
  );
  await assert.rejects(
    adelanto("cotizacion", borrador, "5.00", "tarjeta"),
    invalida,
  );
  // Efectivo sin turno abierto.
  await base.como("vendedor");
  await base.db.exec("reset role");
  await base.db.query(
    "update public.caja_turnos set cerrada = now(), cerrada_por = operador_id, efectivo_contado = 0, efectivo_esperado_cierre = 0 where operador_id = (select id from public.perfiles where rol = 'caja') and cerrada is null",
  );
  await base.como("caja");
  await assert.rejects(
    adelanto("cotizacion", cot, "5.00", "efectivo"),
    invalida,
  );
  // Mismo id con otro importe
  const id = randomUUID();
  await adelanto("cotizacion", cot, "10.00", "tarjeta", id);
  await assert.rejects(
    adelanto("cotizacion", cot, "11.00", "tarjeta", id),
    invalida,
  );
  // Sin escritura directa
  await assert.rejects(
    base.db.query("update public.adelantos_erp set importe = 1 where id = $1", [
      id,
    ]),
  );
  await assert.rejects(
    base.db.query("delete from public.adelantos_erp where id = $1", [id]),
  );
  // Auditoría del alta
  await base.db.exec("reset role");
  const auditado = await base.valor<number>(
    "select count(*)::int as dato from public.auditoria where tabla = 'adelantos_erp' and registro_id = $1",
    [id],
  );
  assert.equal(auditado, 1);
});

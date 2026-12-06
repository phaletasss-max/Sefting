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

const hoy = "(now() at time zone 'America/Lima')::date";

async function tipoCambio(
  compra: string,
  venta: string,
  motivo = "",
  fecha: string | null = null,
) {
  await base.como("admin");
  return base.valor<string>(
    `select public.registrar_tipo_cambio(coalesce($1::date, ${hoy}), $2, $3, 'sbs', $4) as dato`,
    [fecha, compra, venta, motivo],
  );
}

async function cobroMoneda(
  venta: string,
  moneda: string,
  importe: string,
  medio = "transferencia",
  id = randomUUID(),
  rol: "caja" | "admin" | "vendedor" = "caja",
) {
  await base.como(rol);
  return base.valor<string>(
    "select public.registrar_cobro_moneda($1, $2, $3, $4, $5, 'OP-1') as dato",
    [id, venta, moneda, importe, medio],
  );
}

async function venta(id: string) {
  await base.como("admin");
  const { rows } = await base.db.query<{
    total: string;
    moneda: string;
    tipo_cambio: string | null;
    total_moneda: string | null;
    cobrado: string;
  }>(
    `select v.total, v.moneda, v.tipo_cambio, v.total_moneda,
       coalesce((select sum(importe) from public.ventas_taller_cobros where venta_id = v.id), 0) as cobrado
     from public.ventas_taller v where v.id = $1`,
    [id],
  );
  return rows[0];
}

test("tipo de cambio: solo admin, sin fechas futuras y corrección con motivo", async () => {
  await base.como("vendedor");
  await assert.rejects(
    base.db.query(
      `select public.registrar_tipo_cambio(${hoy}, 3.7, 3.75, 'sbs', '')`,
    ),
    denegada,
  );
  await assert.rejects(
    tipoCambio("3.70", "3.75", "", "2999-01-01"),
    invalida,
    "fecha futura",
  );
  await assert.rejects(tipoCambio("3.80", "3.75"), invalida, "compra > venta");
  await assert.rejects(tipoCambio("3.70", "3.75123"), invalida, "decimales");
  const id = await tipoCambio("3.70", "3.75");
  assert.equal(await tipoCambio("3.70", "3.75"), id, "repetir es idempotente");
  await assert.rejects(tipoCambio("3.71", "3.76"), invalida, "falta motivo");
  assert.equal(await tipoCambio("3.71", "3.76", "Error de digitación"), id);
  assert.equal(await tipoCambio("3.70", "3.75", "Vuelve al valor SBS"), id);
  await base.como("vendedor");
  const { rows } = await base.db.query<{ venta: string; motivo: string }>(
    "select venta, motivo_correccion as motivo from public.tipos_cambio_erp",
  );
  assert.deepEqual(rows, [{ venta: "3.7500", motivo: "Vuelve al valor SBS" }]);
});

test("venta en dólares cobrada en soles y en dólares con el tipo de cambio del día", async () => {
  const { visita } = await base.ingresarVisita("Cliente dólares", "60606060");
  const id = await base.convertir(
    await base.cotizacionAprobada({ visita }, "375.00"),
  );
  const inicial = await venta(id);

  await base.como("caja");
  await assert.rejects(
    base.db.query("select public.definir_moneda_venta($1, 'USD')", [id]),
    denegada,
  );
  await base.como("vendedor");
  await base.valor("select public.definir_moneda_venta($1, 'USD') as dato", [
    id,
  ]);
  const usd = await venta(id);
  assert.equal(usd.moneda, "USD");
  assert.equal(usd.tipo_cambio, "3.7500");
  assert.equal(
    Number(usd.total_moneda),
    Math.round((Number(inicial.total) / 3.75) * 100) / 100,
  );

  // El cobro normal en soles se rechaza en una venta en dólares.
  await assert.rejects(base.cobrar(id, "10.00"), invalida);
  // Un cobro en otra moneda en una venta en soles sí usa el flujo de moneda; soles con soles no.
  await assert.rejects(cobroMoneda(id, "USD", "0.001"), invalida);
  await assert.rejects(
    cobroMoneda(id, "USD", "10.00", "transferencia", randomUUID(), "vendedor"),
    denegada,
  );

  // El dólar sube a 3.80: 190 soles en efectivo pagan 50 dólares; en libros valen 187.50.
  await tipoCambio("3.75", "3.80", "Cambio del día");
  await base.abrirTurno("caja", "100");
  const cobroId = randomUUID();
  await cobroMoneda(id, "PEN", "190.00", "efectivo", cobroId);
  assert.equal(
    await cobroMoneda(id, "PEN", "190.00", "efectivo", cobroId),
    cobroId,
    "el reintento no duplica",
  );
  await assert.rejects(
    cobroMoneda(id, "PEN", "191.00", "efectivo", cobroId),
    invalida,
  );
  await base.como("admin");
  const { rows: cobros } = await base.db.query<{
    importe: string;
    aplicado_moneda: string;
    recibido_pen: string;
    diferencia_cambio: string;
    movimiento: string | null;
  }>(
    `select k.importe, k.aplicado_moneda, k.recibido_pen, k.diferencia_cambio,
       m.importe::text || ' ' || m.tipo as movimiento
     from public.ventas_taller_cobros k
     left join public.caja_movimientos m on m.id = k.movimiento_diferencia_id
     where k.venta_id = $1`,
    [id],
  );
  assert.deepEqual(cobros, [
    {
      importe: "187.50",
      aplicado_moneda: "50.00",
      recibido_pen: "190.00",
      diferencia_cambio: "2.50",
      movimiento: "2.50 ingreso",
    },
  ]);

  // El resto se paga en dólares: el saldo en soles queda en cero exacto.
  await base.como("admin");
  const saldo = await base.valor<string>(
    "select saldo_moneda as dato from public.resumen_moneda_ventas where venta_id = $1",
    [id],
  );
  await assert.rejects(
    cobroMoneda(id, "USD", (Number(saldo) + 0.01).toFixed(2)),
    invalida,
    "excede el saldo",
  );
  await cobroMoneda(id, "USD", saldo);
  const final = await venta(id);
  assert.equal(final.cobrado, final.total);
  await base.como("admin");
  assert.equal(
    await base.valor<string>(
      "select saldo_moneda as dato from public.resumen_moneda_ventas where venta_id = $1",
      [id],
    ),
    "0.00",
  );
  await assert.rejects(cobroMoneda(id, "USD", "1.00"), invalida, "sin saldo");
  await base.como("vendedor");
  await assert.rejects(
    base.db.query("select public.definir_moneda_venta($1, 'PEN')", [id]),
    invalida,
    "ya tiene cobros",
  );
});

test("venta en soles cobrada en dólares y cotización en dólares con adelanto", async () => {
  const { visita, cliente } = await base.ingresarVisita(
    "Cliente soles",
    "70707070",
  );
  const soles = await base.convertir(
    await base.cotizacionAprobada({ visita }, "100.00"),
  );
  await assert.rejects(cobroMoneda(soles, "PEN", "10.00"), invalida);
  await cobroMoneda(soles, "USD", "10.00");
  assert.equal((await venta(soles)).cobrado, "38.00");

  // Cotización en borrador expresada en dólares: la venta nace en dólares.
  await base.como("vendedor");
  const cot = await base.valor<string>(
    "select public.crear_cotizacion($1, null, $2, null, 7, '', '', $3) as dato",
    [randomUUID(), cliente, [lineaServicio("380.00")]],
  );
  await base.valor(
    "select public.definir_moneda_cotizacion($1, 'USD', null) as dato",
    [cot],
  );
  await base.como("admin");
  await base.valor("select public.enviar_cotizacion($1) as dato", [cot]);
  await assert.rejects(
    base.db.query("select public.definir_moneda_cotizacion($1, 'PEN', null)", [
      cot,
    ]),
    invalida,
    "solo en borrador",
  );
  await base.valor("select public.aprobar_cotizacion($1, $2, $3) as dato", [
    cot,
    "Aprobador ficticio",
    "whatsapp",
  ]);
  await base.como("caja");
  await base.valor(
    "select public.registrar_adelanto($1, 'cotizacion', $2, 76, 'transferencia', 'OP-2') as dato",
    [randomUUID(), cot],
  );
  const id = await base.convertir(cot);
  const v = await venta(id);
  assert.equal(v.moneda, "USD");
  assert.equal(v.tipo_cambio, "3.8000");
  assert.equal(v.cobrado, "76.00");
  await base.como("admin");
  assert.equal(
    await base.valor<string>(
      "select cobrado_moneda as dato from public.resumen_moneda_ventas where venta_id = $1",
      [id],
    ),
    "20.00",
  );
});

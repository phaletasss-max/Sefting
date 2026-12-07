import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PDFDocument } from "pdf-lib";
import {
  movimientosHistorial,
  filtrosHistorial,
} from "../src/lib/sistema/historial-cliente.ts";
import { construirCuenta } from "../src/lib/sistema/estado-cuenta.ts";
import { renderEstadoCuenta } from "../src/lib/sistema/estado-cuenta-pdf.ts";
import { prepararLogo } from "../src/lib/sistema/documentos-venta/logo.ts";
import { crearBase, denegada, invalida } from "./cobros-fixture.ts";

let base: Awaited<ReturnType<typeof crearBase>>;
before(async () => {
  base = await crearBase();
});
after(async () => {
  await base?.db.close();
});

async function cuenta(
  cliente: string,
  desde: string | null = null,
  hasta: string | null = null,
) {
  return base.valor<Record<string, unknown>>(
    "select public.estado_cuenta_cliente($1, $2, $3) as dato",
    [cliente, desde, hasta],
  );
}

test("el saldo del cliente cuadra con sus ventas, cobros, anulaciones y adelantos", async () => {
  const { visita, cliente } = await base.ingresarVisita(
    "Cliente cuenta ficticio",
    "10101010",
  );
  // Venta de taller de 300 con adelanto de 100 y cobro de 50.
  const cot = await base.cotizacionAprobada({ visita }, "300.00");
  await base.como("caja");
  await base.valor(
    "select public.registrar_adelanto($1, 'cotizacion', $2, 100, 'transferencia', 'OP-1') as dato",
    [randomUUID(), cot],
  );
  const venta = await base.convertir(cot);
  await base.cobrar(venta, "50.00");
  // Venta de mostrador de 80 anulada sin cobros.
  const cot2 = await base.cotizacionAprobada({ cliente }, "80.00");
  const anulada = await base.convertir(cot2);
  await base.db.query(
    "select public.anular_venta_mostrador($1, 'Error de registro')",
    [anulada],
  );
  // Adelanto de 40 dejado como saldo a favor.
  const cot3 = await base.cotizacionAprobada({ cliente }, "40.00");
  await base.como("caja");
  const favor = await base.valor<string>(
    "select public.registrar_adelanto($1, 'cotizacion', $2, 40, 'tarjeta', 'V-9') as dato",
    [randomUUID(), cot3],
  );
  await base.como("admin");
  await base.db.query(
    "select public.liberar_adelanto($1, 'saldo_favor', 'Cliente desiste', null)",
    [favor],
  );

  await base.como("vendedor");
  const r = construirCuenta(await cuenta(cliente));
  assert.ok(r, "la respuesta cuadra");
  assert.equal(r.saldoVentas, 15000);
  assert.equal(r.saldoFavor, 4000);
  assert.equal(r.saldo, 11000);
  assert.equal(r.saldoFinal, 11000);
  assert.equal(r.totales.ventas, 38000);
  assert.equal(r.totales.anulaciones, 8000);
  assert.equal(r.totales.cobros, 5000);
  assert.equal(r.totales.adelantos, 14000);
  const tipos = r.movimientos.map((m) => m.tipo);
  assert.ok(tipos.includes("aplicacion"));
  assert.equal(r.movimientos.find((m) => m.tipo === "aplicacion")?.abono, 0);

  const ventas = movimientosHistorial(r, "ventas");
  assert.equal(ventas.length, 2);
  assert.ok(ventas.some((x) => x.venta_id === anulada && x.anulada));
  assert.ok(ventas.every((x) => x.ventaPropia));
  const cobros = movimientosHistorial(r, "cobros");
  assert.ok(cobros.some((x) => x.tipo === "cobro" && x.abono === 5000));
  assert.ok(cobros.some((x) => x.tipo === "adelanto"));
  assert.equal(filtrosHistorial({ seccion: "ventas", pagina: "2" }).desde, 25);
  assert.equal(
    filtrosHistorial({ seccion: "invalida", pagina: "-1" }).pagina,
    1,
  );
  const externa = {
    ...r,
    movimientos: [
      ...r.movimientos,
      {
        ...r.movimientos[0],
        tipo: "aplicacion_externa" as const,
        venta_id: randomUUID(),
      },
    ],
  };
  assert.equal(
    movimientosHistorial(externa, "cobros").find(
      (x) => x.tipo === "aplicacion_externa",
    )?.ventaPropia,
    false,
  );

  // Cuadra con el saldo de las ventas (resumen_ventas_taller).
  const pendiente = await base.valor<string>(
    "select sum(saldo)::text as dato from public.resumen_ventas_taller where id in ($1, $2)",
    [venta, anulada],
  );
  assert.equal(Number(pendiente) * 100, r.saldoVentas);

  // Con periodo: el saldo anterior más los movimientos del rango da el saldo al cierre.
  const hoy = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date());
  const conRango = construirCuenta(await cuenta(cliente, hoy, hoy));
  assert.ok(conRango);
  assert.equal(conRango.saldoAnterior, 0);
  assert.equal(conRango.saldoFinal, 11000);
  const futuro = construirCuenta(await cuenta(cliente, "2099-01-01", null));
  assert.ok(futuro);
  assert.equal(futuro.saldoAnterior, 11000);
  assert.equal(futuro.movimientos.length, 0);

  // PDF A4 con logo y cabecera.
  const logo = await prepararLogo({}, false);
  assert.ok(logo);
  const pdf = await PDFDocument.load(
    await renderEstadoCuenta(
      r,
      r.cliente,
      { nombre: "Empresa ficticia", ruc: "00000000000" },
      logo,
      new Date().toISOString(),
    ),
  );
  assert.equal(pdf.getTitle(), "Estado de cuenta del cliente");
  assert.ok(pdf.getPages().every((p) => Math.abs(p.getWidth() - 595.28) < 1));
});

test("una devolución con adelanto aplicado deja el saldo en cero", async () => {
  const { cliente } = await base.ingresarVisita(
    "Cliente devolución ficticio",
    "20202020",
  );
  const cot = await base.cotizacionAprobada({ cliente }, "60.00");
  await base.como("caja");
  await base.valor(
    "select public.registrar_adelanto($1, 'cotizacion', $2, 20, 'transferencia', 'OP-2') as dato",
    [randomUUID(), cot],
  );
  const venta = await base.convertir(cot);
  await base.cobrar(venta, "40.00");
  await base.como("admin");
  const cobros = await base.valor<Record<string, string>>(
    "select jsonb_object_agg(id::text, 'DEV-1') as dato from public.ventas_taller_cobros where venta_id = $1",
    [venta],
  );
  await base.db.query(
    "select public.devolver_venta_mostrador($1, 'Cliente devuelve', $2)",
    [venta, cobros],
  );
  const r = construirCuenta(await cuenta(cliente));
  assert.ok(r);
  assert.equal(r.saldo, 0);
  assert.equal(r.totales.devoluciones, 6000);
});

test("permisos y validaciones del estado de cuenta", async () => {
  const { cliente } = await base.ingresarVisita(
    "Cliente permisos ficticio",
    "30303030",
  );
  await base.como("mecanico");
  await assert.rejects(cuenta(cliente), denegada);
  await base.como("caja");
  await assert.rejects(cuenta(randomUUID()), invalida);
  await assert.rejects(cuenta(cliente, "2026-12-10", "2026-12-01"), invalida);
  const vacio = construirCuenta(await cuenta(cliente));
  assert.equal(vacio?.saldo, 0);
  assert.equal(vacio?.movimientos.length, 0);
  // Una respuesta alterada no se muestra.
  const dato = await cuenta(cliente);
  assert.equal(construirCuenta({ ...dato, cuadra: false }), null);
  assert.equal(construirCuenta({ ...dato, saldo_final: 1 }), null);
});

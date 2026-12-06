import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import {
  filtrosCxc,
  reporteCuadra,
  respuestaCxc,
} from "../src/lib/sistema/cxc.ts";
import { crearBase, denegada, invalida, roles } from "./cobros-fixture.ts";

let base: Awaited<ReturnType<typeof crearBase>>;
before(async () => {
  base = await crearBase();
});
after(async () => {
  await base?.db.close();
});

async function cxc(
  vista = "demo",
  corte: string | null = null,
  buscar = "",
  tramo: number | null = null,
  limite = 100,
  desde = 0,
) {
  const dato = await base.valor<unknown>(
    "select public.cuentas_por_cobrar_erp($1, $2, $3, $4, $5, $6) as dato",
    [vista, corte, buscar, tramo, limite, desde],
  );
  const r = respuestaCxc.parse(dato);
  assert.ok(reporteCuadra(r), "tramos y clientes suman el total");
  return r;
}

test("la CxC cuadra con los saldos de las ventas, por cliente y antigüedad", async () => {
  const uno = await base.ingresarVisita("Cliente CxC uno", "40404040");
  const dos = await base.ingresarVisita("Cliente CxC dos", "50505050");
  // Uno: venta de taller de 300 con adelanto de 100; venta de mostrador de 50 de hace 45 días.
  const cot = await base.cotizacionAprobada({ visita: uno.visita }, "300.00");
  await base.como("caja");
  await base.valor(
    "select public.registrar_adelanto($1, 'cotizacion', $2, 100, 'transferencia', 'OP-1') as dato",
    [randomUUID(), cot],
  );
  const v1 = await base.convertir(cot);
  const v2 = await base.convertir(
    await base.cotizacionAprobada({ cliente: uno.cliente }, "50.00"),
  );
  // Dos: venta de 120 de hace 100 días con cobro de 20, y una pagada por completo.
  const v3 = await base.convertir(
    await base.cotizacionAprobada({ cliente: dos.cliente }, "120.00"),
  );
  await base.cobrar(v3, "20.00");
  const v4 = await base.convertir(
    await base.cotizacionAprobada({ cliente: dos.cliente }, "10.00"),
  );
  await base.cobrar(v4, "10.00");
  // Saldo a favor de dos: 15.
  const cot5 = await base.cotizacionAprobada({ cliente: dos.cliente }, "15.00");
  await base.como("caja");
  const favor = await base.valor<string>(
    "select public.registrar_adelanto($1, 'cotizacion', $2, 15, 'tarjeta', 'V-1') as dato",
    [randomUUID(), cot5],
  );
  await base.como("admin");
  await base.db.query(
    "select public.liberar_adelanto($1, 'saldo_favor', 'Queda a cuenta', null)",
    [favor],
  );
  await base.db.exec("reset role");
  await base.db.query(
    "update public.ventas_taller set registrada = now() - interval '45 days' where id = $1",
    [v2],
  );
  await base.db.query(
    "update public.ventas_taller set registrada = now() - interval '100 days' where id = $1",
    [v3],
  );

  await base.como("vendedor");
  const r = await cxc();
  assert.equal(r.total, 350);
  assert.equal(r.cantidad_total, 3);
  assert.deepEqual(r.saldos, [200, 50, 0, 100]);
  const c1 = r.clientes.find((c) => c.cliente_id === uno.cliente);
  const c2 = r.clientes.find((c) => c.cliente_id === dos.cliente);
  assert.equal(c1?.total, 250);
  assert.deepEqual(c1?.tramos, [200, 50, 0, 0]);
  assert.equal(c2?.total, 100);
  assert.equal(c2?.saldo_favor, 15);
  assert.equal(r.ventas.find((v) => v.id === v3)?.dias, 100);
  assert.ok(!r.ventas.some((v) => v.id === v4));

  // Cuadra con el saldo de las ventas y con el indicador del dashboard.
  const saldos = await base.valor<string>(
    "select coalesce(sum(saldo), 0)::text as dato from public.resumen_ventas_taller where anulada is null",
  );
  assert.equal(Number(saldos), r.total);
  await base.como("admin");
  const indicador = await base.valor<{ saldo_pendiente: number }>(
    "select public.indicadores_ventas_taller() as dato",
  );
  assert.equal(Number(indicador.saldo_pendiente), r.total);
  assert.ok([v1, v2, v3].every((id) => r.ventas.some((v) => v.id === id)));

  // Filtros: búsqueda, tramo y paginación.
  await base.como("caja");
  const buscado = await cxc("demo", null, "cxc dos");
  assert.equal(buscado.total_filtrado, 100);
  assert.equal(buscado.total, 350);
  const tramo3 = await cxc("demo", null, "", 3);
  assert.equal(tramo3.cantidad, 1);
  const pagina = await cxc("demo", null, "", null, 1, 1);
  assert.equal(pagina.ventas.length, 1);
  assert.equal(pagina.cantidad, 3);

  // Corte anterior: la venta de hace 45 días existía, la de hoy no.
  const hace50 = new Date(Date.now() - 50 * 86400000);
  const corte = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima",
  }).format(new Date(hace50.getTime() + 10 * 86400000));
  const pasado = await cxc("demo", corte);
  assert.equal(pasado.total, 170);

  // Vista RUC: solo ventas con comprobante aceptado en producción.
  assert.equal((await cxc("ruc")).total, 0);
  await base.db.exec("reset role");
  await base.db.query(
    "insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('produccion','B001',2)",
  );
  await base.db.query(
    "insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por) values ($1,'produccion','boleta','B001',1,'aceptado','Cliente CxC dos','50505050','',current_date,$2)",
    [v3, roles.admin],
  );
  await base.como("vendedor");
  const ruc = await cxc("ruc");
  assert.equal(ruc.total, 100);
  assert.equal(ruc.clientes.length, 1);
});

test("permisos y validaciones de la CxC", async () => {
  await base.como("mecanico");
  await assert.rejects(
    base.db.query(
      "select public.cuentas_por_cobrar_erp('demo', null, '', null, 25, 0)",
    ),
    denegada,
  );
  await base.como("vendedor");
  for (const args of [
    ["otra", null, "", null, 25, 0],
    ["demo", "2999-01-01", "", null, 25, 0],
    ["demo", null, "", 4, 25, 0],
    ["demo", null, "", null, 0, 0],
  ])
    await assert.rejects(
      base.db.query(
        "select public.cuentas_por_cobrar_erp($1, $2, $3, $4, $5, $6)",
        args,
      ),
      invalida,
    );
});

test("filtros de la URL", () => {
  assert.deepEqual(
    filtrosCxc({ vista: "ruc", tramo: "2", buscar: " x ", pagina: "3" }),
    {
      vista: "ruc",
      corte: "",
      buscar: "x",
      tramo: 2,
      pagina: 3,
    },
  );
  const f = filtrosCxc({
    vista: "otra",
    tramo: "9",
    corte: "2999-01-01",
    pagina: "-1",
  });
  assert.equal(f.vista, "demo");
  assert.equal(f.tramo, null);
  assert.equal(f.corte, "");
  assert.equal(f.pagina, 1);
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  alcancePrincipal,
  consolidarAlcance,
} from "../src/lib/sistema/alcance-venta.ts";
import { conciliarOrden } from "../src/lib/sistema/conciliacion-orden.ts";
import { ids, prepararTaller } from "./taller-fixture.ts";

/** Base con un repuesto ficticio de costo 10 y 5 unidades en ALM01. */
async function base() {
  const t = await prepararTaller();
  await t.db.exec(`
    insert into public.productos (legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista)
    values ('CO-FILTRO','Filtro de aceite ficticio','Filtros','Prueba','','NIU','almacenable',true,10,23.6);
    insert into public.existencias values ('CO-E1','CO-FILTRO','ALM01',5);
  `);
  const consumir = (
    orden: string,
    datos: {
      reserva?: string;
      producto?: string;
      cantidad: string;
      id?: string;
    },
  ) =>
    t.db.query(
      "select public.consumir_repuesto_ot($1,$2,$3,$4,$5,$6,null)::text as id",
      [
        datos.id ?? randomUUID(),
        orden,
        datos.reserva ?? null,
        datos.producto ?? null,
        datos.producto ? "ALM01" : null,
        datos.cantidad,
      ],
    );
  const saldo = async () => {
    await t.db.exec("reset role");
    return t.uno<string>(
      "select trim_scale(cantidad)::text as r from public.saldos_stock_erp where producto_id='CO-FILTRO' and almacen='ALM01'",
    );
  };
  return { ...t, consumir, saldo };
}

test("PT-04.2: el consumo en la orden sale como código 10 al costo promedio, consume la reserva y llega al costo de ventas", async () => {
  const { db, como, uno, filas, ingresar, orden, avanzar, consumir, saldo } =
    await base();
  try {
    const visita = await ingresar();
    const ot = await orden(visita);
    const codigo = await uno<string>(
      "select codigo as r from public.ordenes_trabajo where id=$1",
      [ot],
    );
    await como("vendedor");
    const cot = randomUUID();
    await db.query(
      "select public.crear_cotizacion($1,$2,null,null,7,'','',$3)",
      [
        cot,
        visita,
        JSON.stringify([
          {
            producto_id: null,
            tipo: null,
            descripcion: "Mano de obra ficticia",
            unidad: "SERV",
            cantidad: "1",
            precio: "118.00",
            descuento: "0",
            afectacion: "gravado",
          },
          {
            producto_id: "CO-FILTRO",
            tipo: "almacenable",
            descripcion: "x",
            unidad: "NIU",
            cantidad: "2",
            precio: "23.60",
            descuento: "0",
            afectacion: "gravado",
          },
        ]),
      ],
    );
    await db.query("select public.enviar_cotizacion($1)", [cot]);
    await db.query(
      "select public.aprobar_cotizacion($1,'Cliente ficticio','firma')",
      [cot],
    );
    const reserva = await uno<string>(
      "select id::text as r from public.reservas_stock_erp where cotizacion_id=$1",
      [cot],
    );

    // Permisos: caja no consume; el mecánico solo en su orden.
    await como("caja");
    await assert.rejects(consumir(ot, { reserva, cantidad: "2" }), {
      code: "42501",
    });
    await como("mecanico");
    await assert.rejects(consumir(ot, { reserva, cantidad: "2" }), {
      code: "42501",
    });
    await como("vendedor");
    await avanzar(visita, "en_proceso", {
      operador_id: ids.mecanico,
      instrucciones: "Cambiar filtro",
      garantia_dias: 0,
    });
    await assert.rejects(consumir(ot, { reserva, cantidad: "0" }), {
      code: "22023",
    });

    // El mecánico asignado consume la reserva.
    await como("mecanico");
    const pedido = randomUUID();
    await consumir(ot, { reserva, cantidad: "2", id: pedido });
    await consumir(ot, { reserva, cantidad: "2", id: pedido }); // reintento idempotente
    assert.equal(await saldo(), "3");
    assert.equal(
      await uno<string>(
        "select estado as r from public.reservas_stock_erp where id=$1",
        [reserva],
      ),
      "consumida",
    );
    await como("mecanico");
    await assert.rejects(
      consumir(ot, { reserva, cantidad: "1" }),
      /ya se consumió o se liberó/,
    );

    // Repuesto adicional sin reserva: sale del disponible; luego se devuelve lo que no se usó.
    await como("vendedor");
    const adicional = randomUUID();
    await consumir(ot, { producto: "CO-FILTRO", cantidad: "2", id: adicional });
    await assert.rejects(
      consumir(ot, { producto: "CO-FILTRO", cantidad: "2" }),
      /Stock insuficiente de Filtro de aceite ficticio en ALM01: hay 1/,
    );
    await como("mecanico");
    await assert.rejects(
      db.query("select public.devolver_consumo_ot($1,1,'No se usó')", [
        adicional,
      ]),
      { code: "42501" },
    );
    await como("vendedor");
    await assert.rejects(
      db.query("select public.devolver_consumo_ot($1,3,'No se usó')", [
        adicional,
      ]),
      /Solo puedes devolver hasta 2/,
    );
    await db.query("select public.devolver_consumo_ot($1,1,'No se usó')", [
      adicional,
    ]);
    assert.equal(await saldo(), "2");

    // La conciliación de lectura usa la misma vista y RPC que la pantalla.
    await como("vendedor");
    const cotizacionReal = await uno<unknown>(
      "select to_jsonb(q) as r from public.resumen_cotizaciones_erp q where q.id=$1",
      [cot],
    );
    const consumosReales = await uno<unknown>(
      "select public.repuestos_ot_erp($1) as r",
      [ot],
    );
    const conciliacion = conciliarOrden(cotizacionReal, consumosReales, cot);
    assert.ok(conciliacion);
    assert.equal(conciliacion.filas.length, 1);
    assert.equal(conciliacion.filas[0].autorizado, 2);
    assert.equal(conciliacion.filas[0].consumido, 3);
    assert.equal(conciliacion.filas[0].diferencia, 1);
    assert.equal(conciliacion.filas[0].estado, "exceso");
    assert.equal(conciliacion.sinVinculo.length, 1);

    const alcance = alcancePrincipal(cotizacionReal, visita, ot, cot);
    assert.ok(alcance);
    const plan = consolidarAlcance(
      { visita, orden: ot, principal: cot, cotizaciones: [alcance] },
      alcance.lineas.map((l) =>
        l.producto_id
          ? {
              linea_id: l.id,
              estado: "diferida",
              motivo: "Cliente pospone el repuesto",
            }
          : { linea_id: l.id, estado: "realizada" },
      ),
    );
    assert.ok(plan.ok);
    assert.equal(plan.total, 118);
    assert.equal(plan.subtotal, 100);
    assert.equal(plan.igv, 18);
    assert.equal(plan.realizadas.length, 1);
    assert.equal(plan.diferidas.length, 1);

    // El kardex muestra el consumo (10) y su devolución (20) con el número de la orden.
    await como("admin");
    const kardex = await filas<{
      tipo_sunat: string;
      documento: string;
      entrada: string | null;
      salida: string | null;
      costo_total: string;
    }>(
      "select tipo_sunat, documento, trim_scale(entrada)::text as entrada, trim_scale(salida)::text as salida, costo_total::text from public.kardex_valorizado_erp('CO-FILTRO','ALM01',current_date-1,current_date+1) where fila='movimiento' and tipo='consumo' order by orden",
    );
    assert.deepEqual(
      kardex.map((k) => [
        k.tipo_sunat,
        k.entrada ?? "-" + k.salida,
        k.costo_total,
      ]),
      [
        ["10", "-2", "20.00"],
        ["10", "-2", "20.00"],
        ["20", "1", "10.00"],
      ],
    );
    assert.ok(kardex.every((k) => k.documento.startsWith("Consumo " + codigo)));

    // La venta de la cotización no mueve stock y su costo es el de los consumos netos.
    await como("vendedor");
    const venta = await uno<string>(
      "select public.convertir_cotizacion($1)::text as r",
      [cot],
    );
    assert.equal(await saldo(), "2");
    await como("admin");
    const costos = () =>
      filas<{ orden: number; costo: string }>(
        "select i.orden, c.costo_total::text as costo from public.ventas_taller_items i join public.costos_venta_erp c on c.id=i.id where i.venta_id=$1 order by i.orden",
        [venta],
      );
    // Línea 2 (el filtro cotizado): 20. El adicional neto (10) va a la primera línea.
    assert.deepEqual(await costos(), [
      { orden: 1, costo: "10.00" },
      { orden: 2, costo: "20.00" },
    ]);
    // Un consumo posterior a la venta también llega a su costo.
    await consumir(ot, { producto: "CO-FILTRO", cantidad: "1" });
    assert.deepEqual(await costos(), [
      { orden: 1, costo: "20.00" },
      { orden: 2, costo: "20.00" },
    ]);
    assert.deepEqual(
      await filas(
        "select costo_total::text, utilidad_bruta::text from public.costo_ventas_erp where venta_id=$1",
        [venta],
      ),
      [{ costo_total: "40.00", utilidad_bruta: "100.00" }],
    );

    // Nadie escribe las tablas directamente.
    await assert.rejects(
      db.query("update public.consumos_ot_erp set devuelta=0"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

test("PT-04.2: la venta de taller con repuestos del almacén y el consumo no descuentan dos veces", async () => {
  const { db, como, ingresar, orden, enReparacion, consumir, saldo } =
    await base();
  try {
    const venta = (visita: string) =>
      db.query("select public.crear_venta_taller($1,$2::jsonb)", [
        visita,
        JSON.stringify([
          {
            tipo: "servicio",
            descripcion: "Mano de obra",
            cantidad: "1",
            precio: "280.00",
          },
          {
            tipo: "repuesto",
            descripcion: "Filtro",
            cantidad: "1",
            precio: "20.00",
            producto_id: "CO-FILTRO",
            almacen: "ALM01",
          },
        ]),
      ]);

    // La orden consumió: la venta no puede descontar el repuesto otra vez.
    const v1 = await ingresar();
    await enReparacion(v1);
    await como("vendedor");
    await consumir((await orden(v1)) as string, {
      producto: "CO-FILTRO",
      cantidad: "1",
    });
    await como("vendedor");
    await assert.rejects(venta(v1), /ya salieron como consumo de la orden/);
    assert.equal(await saldo(), "4");

    // La venta descontó: la orden no puede consumir.
    const v2 = await ingresar();
    await enReparacion(v2);
    await como("vendedor");
    await venta(v2);
    assert.equal(await saldo(), "3");
    await como("vendedor");
    await assert.rejects(
      consumir((await orden(v2)) as string, {
        producto: "CO-FILTRO",
        cantidad: "1",
      }),
      /ya salieron del almacén con su venta/,
    );
  } finally {
    await db.close();
  }
});

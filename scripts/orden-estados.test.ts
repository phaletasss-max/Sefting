import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, prepararTaller } from "./taller-fixture.ts";

test("PT-21.2: matriz de transiciones de la orden por rol", async () => {
  const { db, como, uno, ingresar, avanzar, orden, aprobarCalidad } =
    await prepararTaller();
  const estado = (ot: string) =>
    uno<string>("select estado as r from public.ordenes_trabajo where id=$1", [
      ot,
    ]);
  const cambiar = (ot: string, nuevo: string, nota: string | null = null) =>
    db.query("select public.cambiar_estado_ot($1,$2,$3)", [ot, nuevo, nota]);
  try {
    const visita = await ingresar();
    const ot = await orden(visita);
    await como("admin");
    assert.equal(await estado(ot), "pendiente");

    // Caja no cambia estados; el mecánico sin asignar tampoco.
    await como("caja");
    await assert.rejects(cambiar(ot, "en_diagnostico"), /Acceso denegado/);
    await como("mecanico");
    await assert.rejects(cambiar(ot, "en_diagnostico"), /Acceso denegado/);

    // Estados que se registran por otro camino.
    await como("vendedor");
    await assert.rejects(
      cambiar(ot, "esperando_aprobacion"),
      /Registra la cotización/,
    );
    await assert.rejects(cambiar(ot, "entregado"), /acta de salida/);
    await assert.rejects(cambiar(ot, "cancelado"), /cancelación de la orden/);
    await assert.rejects(cambiar(ot, "terminado"), /No se puede pasar/);
    await assert.rejects(cambiar(ot, "inventado"), /No se puede pasar/);
    await cambiar(ot, "en_diagnostico");
    assert.equal(await estado(ot), "en_diagnostico");
    await assert.rejects(cambiar(ot, "en_diagnostico"), /No se puede pasar/);

    // La visita mueve la orden: cotizado → Esperando aprobación, aprobado → En reparación.
    await avanzar(visita, "cotizado", {
      descripcion: "Cambio de embrague",
      subtotal: "500",
    });
    assert.equal(await estado(ot), "esperando_aprobacion");
    await avanzar(visita, "aprobado");
    assert.equal(await estado(ot), "en_reparacion");
    await assert.rejects(cambiar(ot, "control_calidad"), /Asigna el mecánico/);
    await assert.rejects(cambiar(ot, "esperando_repuestos"), /qué repuestos/);
    await cambiar(ot, "esperando_repuestos", "Kit de embrague en camino");
    // Asignar el mecánico mantiene la espera de repuestos.
    await avanzar(visita, "en_proceso", {
      operador_id: ids.mecanico,
      instrucciones: "Cambiar kit de embrague",
      garantia_dias: 30,
    });
    assert.equal(await estado(ot), "esperando_repuestos");

    // El mecánico asignado mueve su orden; otro mecánico no.
    await como("otro");
    await assert.rejects(cambiar(ot, "en_reparacion"), /Acceso denegado/);
    await como("mecanico");
    await cambiar(ot, "en_reparacion");
    await cambiar(ot, "control_calidad");
    assert.equal(await estado(ot), "control_calidad");
    await assert.rejects(
      cambiar(ot, "en_reparacion", "Ajustar"),
      /Solo quien controla/,
    );
    await assert.rejects(cambiar(ot, "terminado"), /Solo quien controla/);
    await como("vendedor");
    await assert.rejects(cambiar(ot, "en_reparacion"), /qué se debe corregir/);
    await cambiar(ot, "en_reparacion", "Regular el pedal");
    await como("mecanico");
    await cambiar(ot, "control_calidad");
    await como("vendedor");
    // PT-23.1: sin control de calidad no se termina; con él aprobado, sí.
    await assert.rejects(cambiar(ot, "terminado"), /control de calidad/);
    await aprobarCalidad(visita);
    assert.equal(await estado(ot), "terminado");
    assert.equal(
      await uno("select estado as r from public.visitas where id=$1", [visita]),
      "listo",
    );
    await assert.rejects(cambiar(ot, "en_reparacion", "x"), /ya no admite/);
    await assert.rejects(
      db.query("select public.cancelar_ot($1,$2)", [ot, "Cliente desiste"]),
      /ya no se puede cancelar/,
    );

    // Nadie escribe el estado directamente.
    await assert.rejects(
      db.query("update public.ordenes_trabajo set estado='pendiente'"),
      /permission denied/,
    );
  } finally {
    await db.close();
  }
});

test("PT-21.2: cancelar exige motivo, respeta el rol y deja salir el vehículo sin cobro", async () => {
  const { db, como, uno, filas, ingresar, avanzar, orden, enReparacion } =
    await prepararTaller();
  const cancelar = (ot: string, motivo: string) =>
    db.query("select public.cancelar_ot($1,$2)", [ot, motivo]);
  try {
    // Antes de aprobar, ventas cancela.
    const v1 = await ingresar();
    const ot1 = await orden(v1);
    await como("vendedor");
    await avanzar(v1, "cotizado", { descripcion: "Pintura", subtotal: "800" });
    await assert.rejects(cancelar(ot1, "no"), /motivo de la cancelación/);
    await como("mecanico");
    await assert.rejects(cancelar(ot1, "Cliente desiste"), /Acceso denegado/);
    await como("vendedor");
    await cancelar(ot1, "El cliente no aprobó el presupuesto");
    assert.deepEqual(
      await filas(
        "select estado, motivo_cancelacion, cancelada_por::text as por from public.ordenes_trabajo where id=$1",
        [ot1],
      ),
      [
        {
          estado: "cancelado",
          motivo_cancelacion: "El cliente no aprobó el presupuesto",
          por: ids.vendedor,
        },
      ],
    );
    // La orden cancelada no sigue avanzando.
    await assert.rejects(
      avanzar(v1, "aprobado"),
      /presupuesto vigente|cancelada/,
    );
    await assert.rejects(
      db.query("select public.cambiar_estado_ot($1,'en_diagnostico',null)", [
        ot1,
      ]),
      /ya no admite/,
    );
    // Sale sin venta ni autorización, con su acta de salida.
    await assert.rejects(
      db.query("select public.retirar_vehiculo_cancelado($1,10,'{}')", [v1]),
      /Kilometraje inválido/,
    );
    await db.query("select public.retirar_vehiculo_cancelado($1,1001,'{}')", [
      v1,
    ]);
    assert.deepEqual(
      await filas(
        "select v.estado as visita, o.estado as orden, a.observaciones like 'Retiro sin trabajo: orden OT-000001 cancelada.%' as acta from public.visitas v join public.ordenes_trabajo o on o.visita_id=v.id join public.actas a on a.visita_id=v.id and a.tipo='salida' where v.id=$1",
        [v1],
      ),
      [{ visita: "entregado", orden: "cancelado", acta: true }],
    );

    // Con el trabajo en curso, solo administración cancela.
    const v2 = await ingresar();
    const ot2 = await orden(v2);
    await enReparacion(v2);
    await como("vendedor");
    await assert.rejects(
      cancelar(ot2, "Cliente se lleva el vehículo"),
      /solo administración/,
    );
    await como("admin");
    await cancelar(ot2, "Cliente se lleva el vehículo");
    await como("mecanico");
    await assert.rejects(avanzar(v2, "listo"), /está cancelada/);
    await como("vendedor");
    await assert.rejects(
      db.query("select public.retirar_vehiculo_cancelado($1,1001,'{}')", [v1]),
      /Solo sale por aquí/,
    );
    await db.query("select public.retirar_vehiculo_cancelado($1,1002,'{}')", [
      v2,
    ]);

    // El retiro sin trabajo de siempre también deja la orden cancelada con su motivo.
    const v3 = await ingresar();
    await como("vendedor");
    await db.query("select public.retirar_sin_trabajo($1,$2,1000,'{}')", [
      v3,
      "Solo vino a cotizar",
    ]);
    assert.deepEqual(
      await filas(
        "select estado, motivo_cancelacion from public.ordenes_trabajo where visita_id=$1",
        [v3],
      ),
      [{ estado: "cancelado", motivo_cancelacion: "Solo vino a cotizar" }],
    );

    // Con venta vigente no se cancela.
    const v4 = await ingresar();
    const ot4 = await orden(v4);
    await enReparacion(v4);
    await db.query("select public.crear_venta_taller($1,$2)", [
      v4,
      JSON.stringify([
        {
          tipo: "servicio",
          descripcion: "Cambio de amortiguadores",
          cantidad: "1",
          precio: "300",
        },
      ]),
    ]);
    await como("admin");
    await assert.rejects(cancelar(ot4, "Desiste"), /venta vigente/);

    // El tablero muestra la orden y su estado.
    const tablero = await uno<{
      abiertas: { codigo: string; estado: string }[];
      entregadas: { codigo: string; estado: string }[];
    }>("select public.tablero_taller_erp() as r");
    assert.deepEqual(
      tablero?.abiertas.map((f) => [f.codigo, f.estado]),
      [["OT-000004", "en_reparacion"]],
    );
    assert.deepEqual(tablero?.entregadas.map((f) => f.estado).sort(), [
      "cancelado",
      "cancelado",
      "cancelado",
    ]);
    await como("mecanico");
    await assert.rejects(
      db.query("select public.tablero_taller_erp()"),
      /Acceso denegado/,
    );
  } finally {
    await db.close();
  }
});

test("PT-21.2: las órdenes existentes toman el estado de su visita", async () => {
  const t = await prepararTaller("20261207020200");
  try {
    const { db, como, filas, ingresar, avanzar, orden } = t;
    const pendiente = await ingresar();
    const cotizada = await ingresar();
    await avanzar(cotizada, "cotizado", {
      descripcion: "Frenos",
      subtotal: 90,
    });
    const retirada = await ingresar();
    await como("vendedor");
    await db.query("select public.retirar_sin_trabajo($1,$2,1000,'{}')", [
      retirada,
      "No autorizó el trabajo",
    ]);
    await t.resto();
    await como("admin");
    assert.deepEqual(
      await filas(
        "select estado, motivo_cancelacion from public.ordenes_trabajo order by numero",
      ),
      [
        { estado: "pendiente", motivo_cancelacion: null },
        { estado: "esperando_aprobacion", motivo_cancelacion: null },
        { estado: "cancelado", motivo_cancelacion: "No autorizó el trabajo" },
      ],
    );
    assert.ok(await orden(pendiente));
  } finally {
    await t.db.close();
  }
});

test("PT-21.2: la pantalla ofrece solo las transiciones del rol", async () => {
  const { transicionesOrden, puedeCancelarOrden } =
    await import("../src/lib/sistema/orden-trabajo.ts");
  const botones = (...a: Parameters<typeof transicionesOrden>) =>
    transicionesOrden(...a).map((t) => t.estado);
  assert.deepEqual(botones("pendiente", "caja"), []);
  assert.deepEqual(botones("pendiente", "mecanico"), []);
  assert.deepEqual(botones("pendiente", "mecanico", { asignado: true }), [
    "en_diagnostico",
  ]);
  assert.deepEqual(botones("en_reparacion", "vendedor"), [
    "esperando_repuestos",
  ]);
  assert.deepEqual(botones("en_reparacion", "vendedor", { enProceso: true }), [
    "esperando_repuestos",
    "control_calidad",
  ]);
  assert.deepEqual(
    botones("control_calidad", "mecanico", { asignado: true }),
    [],
  );
  assert.deepEqual(botones("control_calidad", "admin"), ["en_reparacion"]);
  assert.equal(puedeCancelarOrden("en_reparacion", "vendedor"), false);
  assert.equal(puedeCancelarOrden("en_reparacion", "admin"), true);
  assert.equal(puedeCancelarOrden("terminado", "admin"), false);
  assert.equal(puedeCancelarOrden("pendiente", "mecanico"), false);
});

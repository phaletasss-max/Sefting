import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { ids, prepararTaller } from "./taller-fixture.ts";

test("PT-30.2: las operaciones sin señal se aplican una vez, con su hora, y los cambios cruzados quedan en conflicto", async () => {
  const { db, como, uno, ingresar, enReparacion, orden } =
    await prepararTaller();
  const hace = (min: number) =>
    new Date(Date.now() - min * 60_000).toISOString();
  const sync = (
    op: string,
    tipo: string,
    tarea: string | null,
    momento: string,
    extra: { orden?: string; texto?: string } = {},
  ) =>
    uno<{ resultado: string; mensaje: string | null }>(
      "select public.sincronizar_operacion_erp($1,$2,$3,$4,$5,$6::timestamptz) r",
      [op, tipo, tarea, extra.orden ?? null, extra.texto ?? null, momento],
    );
  try {
    const v1 = (await ingresar())!,
      v2 = (await ingresar())!;
    const ot1 = (await orden(v1))!,
      ot2 = (await orden(v2))!;
    await enReparacion(v1);
    await enReparacion(v2, "otro");
    await como("vendedor");
    const tarea = (ot: string, d: string) =>
      uno<string>(
        "select public.agregar_tarea_ot($1,$2,null,$3,30)::text as r",
        [ot, d, ids.mecanico],
      );
    const a = (await tarea(ot1, "Cambiar amortiguadores"))!;
    const b = (await tarea(ot1, "Revisar rótulas"))!;
    await db.exec(
      "reset role; update public.ot_tareas set creada = now() - interval '3 hours'",
    );

    await como("vendedor");
    await assert.rejects(
      sync(randomUUID(), "iniciar", a, hace(120)),
      /Solo el mecánico/,
    );

    await como("mecanico");
    const op1 = randomUUID();
    assert.equal(
      (await sync(op1, "iniciar", a, hace(120)))?.resultado,
      "aplicada",
    );
    assert.equal(
      (await sync(op1, "iniciar", a, hace(120)))?.resultado,
      "repetida",
    );
    assert.equal(
      (await sync(randomUUID(), "pausar", a, hace(90)))?.resultado,
      "aplicada",
    );

    await db.exec("reset role");
    const tramos = await db.query<{ min: number }>(
      "select round(extract(epoch from fin - inicio) / 60)::int as min from public.ot_tiempos where tarea_id=$1",
      [a],
    );
    assert.deepEqual(
      tramos.rows.map((r) => r.min),
      [30],
      "un solo tramo, con la hora real de inicio y pausa",
    );

    await como("mecanico");
    const cruce = await sync(randomUUID(), "iniciar", b, hace(100));
    assert.equal(cruce?.resultado, "conflicto");
    assert.match(cruce?.mensaje ?? "", /se cruza/);
    assert.equal(
      (await sync(randomUUID(), "iniciar", b, hace(80)))?.resultado,
      "aplicada",
    );
    assert.equal(
      (await sync(randomUUID(), "terminar", b, hace(60)))?.resultado,
      "aplicada",
    );
    const nota = await sync(randomUUID(), "nota", null, hace(55), {
      orden: ot1,
      texto: "Falta el buje izquierdo",
    });
    assert.equal(nota?.resultado, "aplicada");

    await db.exec("reset role");
    assert.equal(
      await uno<string>(
        "select estado as r from public.ot_tareas where id=$1",
        [b],
      ),
      "terminada",
    );
    assert.equal(
      await uno<number>(
        "select round(extract(epoch from now() - terminada) / 60)::int as r from public.ot_tareas where id=$1",
        [b],
      ),
      60,
    );
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.ot_eventos where orden_id=$1 and detalle like '%sin señal%'",
        [ot1],
      ),
      2,
      "la tarea terminada y la nota quedan en la línea de tiempo",
    );

    // Lo que cambió mientras no había señal no se aplica.
    await como("vendedor");
    await db.query("select public.terminar_tarea_ot($1)", [a]);
    await como("mecanico");
    const tarde = await sync(randomUUID(), "iniciar", a, hace(10));
    assert.equal(tarde?.resultado, "conflicto");
    assert.match(tarde?.mensaje ?? "", /terminada o anulada/);
    const ajena = await sync(randomUUID(), "nota", null, hace(5), {
      orden: ot2,
      texto: "Nota en orden ajena",
    });
    assert.equal(ajena?.resultado, "conflicto");
    for (const momento of [
      new Date(Date.now() + 30 * 60_000).toISOString(),
      hace(49 * 60),
    ])
      assert.equal(
        (await sync(randomUUID(), "pausar", a, momento))?.resultado,
        "conflicto",
      );
    assert.equal(
      (await sync(randomUUID(), "iniciar", randomUUID(), hace(5)))?.resultado,
      "conflicto",
      "tarea inexistente",
    );

    // Otro mecánico no puede reutilizar el id de una operación ajena.
    await como("otro");
    await assert.rejects(
      sync(op1, "iniciar", a, hace(5)),
      /Operación inválida/,
    );
    await assert.rejects(
      db.query("select count(*) from privado.operaciones_sin_conexion"),
      /permission denied/,
    );

    await db.exec("reset role");
    const resumen = await db.query<{ resultado: string; n: number }>(
      "select resultado, count(*)::int n from privado.operaciones_sin_conexion group by 1 order by 1",
    );
    assert.deepEqual(
      resumen.rows.map((r) => [r.resultado, r.n]),
      [
        ["aplicada", 5],
        ["conflicto", 6],
      ],
    );
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.ot_tiempos where tarea_id=$1",
        [a],
      ),
      1,
      "el conflicto no dejó tramos",
    );
  } finally {
    await db.close();
  }
});

test("PT-30.2: la cola local valida cada operación y la envía en el orden en que ocurrió", async () => {
  const { nuevaOperacion, operacionCola, ordenCola } =
    await import("../src/lib/sistema/cola-sin-conexion.ts");
  const usuario = ids.mecanico;
  const tarea = "00000000-0000-4000-8000-00000000aaaa";
  const orden = "00000000-0000-4000-8000-00000000bbbb";
  const a = nuevaOperacion(
    {
      usuario,
      tipo: "pausar",
      tarea,
      orden: null,
      texto: null,
      descripcion: "Pausar",
    },
    new Date("2026-12-07T15:10:00Z"),
  );
  const b = nuevaOperacion(
    {
      usuario,
      tipo: "iniciar",
      tarea,
      orden: null,
      texto: null,
      descripcion: "Iniciar",
    },
    new Date("2026-12-07T15:00:00Z"),
  );
  const c = nuevaOperacion(
    {
      usuario,
      tipo: "nota",
      tarea: null,
      orden,
      texto: "Falta repuesto",
      descripcion: "Nota",
    },
    new Date("2026-12-07T15:05:00Z"),
  );
  assert.deepEqual(
    ordenCola([a, c, b]).map((o) => o.tipo),
    ["iniciar", "nota", "pausar"],
  );
  assert.notEqual(a.id, b.id);
  for (const malo of [
    { ...a, tarea: null },
    { ...c, orden: null },
    { ...c, texto: "x" },
    { ...a, texto: "no va" },
    { ...a, momento: "ayer" },
    { ...a, extra: 1 },
  ])
    assert.equal(
      operacionCola.safeParse(malo).success,
      false,
      JSON.stringify(malo),
    );
});

test("PT-30.2: el mecánico sube fotos de avance solo de sus órdenes y se registran una vez", async () => {
  const { db, como, uno, ingresar, enReparacion, orden } =
    await prepararTaller();
  const vehiculoDe = (v: string) =>
    uno<string>("select vehiculo_id::text r from public.visitas where id=$1", [
      v,
    ]);
  const subir = (vehiculo: string, archivo = `foto-${randomUUID()}.jpg`) =>
    db.query(
      "insert into storage.objects(bucket_id,name,owner_id,metadata) values('evidencias',$1,$2,$3)",
      [
        `vehiculo/${vehiculo}/${archivo}`,
        ids.mecanico,
        { mimetype: "image/jpeg", size: 120_000 },
      ],
    );
  const registrar = (
    op: string,
    ot: string,
    rutas: string[],
    momento: string,
  ) =>
    uno<{ resultado: string; mensaje: string | null }>(
      "select public.registrar_fotos_avance_erp($1,$2,$3,$4::timestamptz) r",
      [
        op,
        ot,
        JSON.stringify(rutas.map((ruta) => ({ tipo: "dano", ruta }))),
        momento,
      ],
    );
  try {
    const v1 = (await ingresar())!,
      v2 = (await ingresar())!,
      v3 = (await ingresar())!;
    const ot1 = (await orden(v1))!,
      ot2 = (await orden(v2))!;
    await enReparacion(v1);
    await enReparacion(v2, "otro");
    await db.exec("reset role");
    const [a, b, c] = [
      await vehiculoDe(v1),
      await vehiculoDe(v2),
      await vehiculoDe(v3),
    ] as string[];

    await como("mecanico");
    const ruta = `vehiculo/${a}/foto-${randomUUID()}.jpg`;
    await subir(a, ruta.split("/")[2]);
    for (const [vehiculo, archivo] of [
      [b, `foto-${randomUUID()}.jpg`],
      [c, `foto-${randomUUID()}.jpg`],
      [a, `firma-${randomUUID()}.png`],
    ])
      await assert.rejects(
        subir(vehiculo, archivo),
        /row-level security/,
        `${vehiculo}/${archivo}`,
      );
    assert.equal(
      await uno<number>("select count(*)::int r from storage.objects"),
      0,
      "el mecánico no lee el bucket",
    );

    const op = randomUUID();
    const hace20 = new Date(Date.now() - 20 * 60_000).toISOString();
    assert.equal(
      (await registrar(op, ot1, [ruta], hace20))?.resultado,
      "aplicada",
    );
    assert.equal(
      (await registrar(op, ot1, [ruta], hace20))?.resultado,
      "repetida",
    );
    const ajena = await registrar(randomUUID(), ot2, [ruta], hace20);
    assert.equal(ajena?.resultado, "conflicto");
    const sinArchivo = await registrar(
      randomUUID(),
      ot1,
      [`vehiculo/${a}/foto-${randomUUID()}.jpg`],
      hace20,
    );
    assert.equal(sinArchivo?.resultado, "conflicto");
    assert.match(sinArchivo?.mensaje ?? "", /no se subió/);
    await como("vendedor");
    await assert.rejects(
      registrar(randomUUID(), ot1, [ruta], hace20),
      /Solo el mecánico/,
    );

    await db.exec("reset role");
    const fotos = await db.query<{ momento: string; visible_cliente: boolean }>(
      "select momento, visible_cliente from public.fotos_visita where visita_id=$1",
      [v1],
    );
    assert.deepEqual(fotos.rows, [
      { momento: "avance", visible_cliente: false },
    ]);
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.ot_eventos where orden_id=$1 and detalle like '1 foto de avance registrada (tomada sin señal%'",
        [ot1],
      ),
      1,
    );
  } finally {
    await db.close();
  }
});

test("PT-30.2: una foto en cola lleva su orden y vehículo, y solo rutas de ese vehículo", async () => {
  const { nuevaOperacion, operacionCola } =
    await import("../src/lib/sistema/cola-sin-conexion.ts");
  const vehiculo = "00000000-0000-4000-8000-00000000cccc";
  const orden = "00000000-0000-4000-8000-00000000bbbb";
  const foto = nuevaOperacion({
    usuario: ids.mecanico,
    tipo: "foto",
    tarea: null,
    orden,
    texto: null,
    vehiculo,
    descripcion: "Foto de avance",
  });
  assert.equal(foto.fotos, null, "antes de subir no tiene ruta");
  const ruta = `vehiculo/${vehiculo}/foto-${randomUUID()}.jpg`;
  assert.ok(
    operacionCola.safeParse({ ...foto, fotos: [{ tipo: "dano", ruta }] })
      .success,
  );
  for (const malo of [
    { ...foto, vehiculo: null },
    { ...foto, orden: null },
    { ...foto, tarea: orden },
    {
      ...foto,
      fotos: [
        {
          tipo: "dano",
          ruta: `vehiculo/${randomUUID()}/foto-${randomUUID()}.jpg`,
        },
      ],
    },
    {
      ...foto,
      fotos: [{ tipo: "dano", ruta: `vehiculo/${vehiculo}/firma-x.png` }],
    },
  ])
    assert.equal(
      operacionCola.safeParse(malo).success,
      false,
      JSON.stringify(malo),
    );
  // Las operaciones guardadas antes de existir las fotos siguen siendo válidas.
  const {
    vehiculo: _v,
    fotos: _f,
    ...vieja
  } = nuevaOperacion({
    usuario: ids.mecanico,
    tipo: "pausar",
    tarea: orden,
    orden: null,
    texto: null,
    descripcion: "Pausar",
  });
  void _v;
  void _f;
  assert.ok(operacionCola.safeParse(vieja).success);
});

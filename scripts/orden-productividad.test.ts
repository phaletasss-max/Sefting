import assert from "node:assert/strict";
import { test } from "node:test";
import { ids, prepararTaller } from "./taller-fixture.ts";

type Fila = {
  mecanico_id: string;
  horas_registradas: number;
  tareas: number;
  horas_estandar: number;
  horas_reales: number;
  eficiencia: number | null;
  costo: number | null;
};

test("PT-22.3: eficiencia de cada mecánico en el mes", async () => {
  const { db, como, uno, ingresar, enReparacion, orden } =
    await prepararTaller();
  const reporte = async (mes = "2026-11-15") =>
    (await uno<{
      mes: string;
      costo_hora: number | null;
      mecanicos: Fila[];
      servicios: {
        servicio: string;
        tareas: number;
        horas_estandar: number;
        horas_reales: number;
        eficiencia: number | null;
      }[];
      tareas_sin_tiempo: number;
    }>("select public.productividad_taller_erp($1) as r", [mes]))!;
  try {
    await db.exec(`
      insert into public.productos (legacy_id, nombre, categoria, marca, descripcion, unidad, tipo, activo, precio_minorista) values
        ('SERV-ALIN', 'Alineamiento ficticio', 'Taller', '', '', 'SERV', 'servicio', true, 50);
    `);
    const v = await ingresar();
    const ot = await orden(v);
    await enReparacion(v);
    await como("admin");
    await db.query("select public.asignar_mecanicos_ot($1,$2,$3)", [
      ot,
      [ids.mecanico, ids.otro],
      ids.mecanico,
    ]);
    await como("vendedor");
    const tarea = (desc: string | null, prod: string | null, min: number) =>
      uno<string>(
        "select public.agregar_tarea_ot($1,$2,$3,null,$4)::text as r",
        [ot, desc, prod, min],
      );
    const alin = await tarea(null, "SERV-ALIN", 60);
    const frenos = await tarea("Revisar frenos", null, 30);
    const sinTiempo = await tarea("Lavado de motor", null, 20);
    const octubre = await tarea("Tarea de otro mes", null, 10);

    // Tramos ficticios en noviembre de 2026 (hora de Lima), cargados directamente.
    await db.exec("reset role");
    const tramo = (t: string, m: string, inicio: string, minutos: number) =>
      db.query(
        "insert into public.ot_tiempos (tarea_id, mecanico_id, inicio, fin, cerrado_por) values ($1,$2,$3::timestamptz,$3::timestamptz + make_interval(mins => $4),'pausa')",
        [t, m, inicio, minutos],
      );
    // Alineamiento: 60 min estándar; mecánico 50 min y otro 30 min (80 reales).
    await tramo(alin, ids.mecanico!, "2026-11-10 09:00-05", 50);
    await tramo(alin, ids.otro!, "2026-11-10 10:00-05", 30);
    // Frenos: 30 min estándar; mecánico 20 min.
    await tramo(frenos, ids.mecanico!, "2026-11-11 09:00-05", 20);
    // Tarea terminada en octubre: no cuenta en noviembre.
    await tramo(octubre, ids.mecanico!, "2026-10-31 18:00-05", 15);
    const terminar = (t: string, cuando: string) =>
      db.query(
        "update public.ot_tareas set estado='terminada', terminada=$2::timestamptz where id=$1",
        [t, cuando],
      );
    await terminar(alin, "2026-11-10 11:00-05");
    await terminar(frenos, "2026-11-11 10:00-05");
    await terminar(sinTiempo, "2026-11-12 10:00-05");
    await terminar(octubre, "2026-10-31 19:00-05");

    // Solo administración ve el reporte y fija el costo por hora.
    await como("vendedor");
    await assert.rejects(reporte(), /Solo administración/);
    await assert.rejects(
      db.query("select public.actualizar_costo_hora_taller(20)"),
      /Solo administración/,
    );
    await como("admin");
    await assert.rejects(
      db.query("select public.actualizar_costo_hora_taller(-1)"),
      /costo por hora/,
    );
    let r = await reporte();
    assert.equal(r.mes, "2026-11");
    assert.equal(r.costo_hora, null);
    const fila = (id: string) => r.mecanicos.find((m) => m.mecanico_id === id)!;
    // Mecánico: estándar 60×50/80 = 37,5 + 30 = 67,5 min; reales 70 min.
    assert.equal(fila(ids.mecanico!).tareas, 2);
    assert.equal(Number(fila(ids.mecanico!).horas_estandar), 1.13);
    assert.equal(Number(fila(ids.mecanico!).horas_reales), 1.17);
    assert.equal(Number(fila(ids.mecanico!).eficiencia), 96.4);
    assert.equal(Number(fila(ids.mecanico!).horas_registradas), 1.17);
    assert.equal(fila(ids.mecanico!).costo, null);
    // Otro: estándar 60×30/80 = 22,5; reales 30 → 75 %.
    assert.equal(Number(fila(ids.otro!).eficiencia), 75);
    assert.equal(r.tareas_sin_tiempo, 1);
    assert.deepEqual(
      r.servicios.map((s) => [s.servicio, s.tareas, Number(s.eficiencia)]),
      [
        ["Alineamiento ficticio", 1, 75],
        ["Tareas libres (sin servicio)", 1, 150],
      ],
    );

    await db.query("select public.actualizar_costo_hora_taller(12.50)");
    r = await reporte();
    assert.equal(Number(r.costo_hora), 12.5);
    // 70 min registrados × S/ 12,50 la hora.
    assert.equal(Number(fila(ids.mecanico!).costo), 14.58);

    // Octubre solo tiene la tarea de ese mes.
    r = await reporte("2026-10-01");
    assert.equal(r.mecanicos.length, 1);
    assert.equal(Number(r.mecanicos[0].eficiencia), 66.7);
    await assert.rejects(reporte("2019-12-01"), /mes válido/);
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import { configCorreo } from "../src/lib/sistema/correo-cotizacion.ts";
import {
  armarReporte,
  enviarReportesPendientes,
  nuevoPrograma,
  reportesProgramables,
} from "../src/lib/sistema/reportes-programados.ts";

const gmail = configCorreo({
  SEFTING_CORREO_HABILITADO: "1",
  SEFTING_CORREO_MODO: "gmail",
  SEFTING_CORREO_FROM: "taller@example.test",
  GMAIL_CLIENT_ID: "1234567890-ficticio.apps.googleusercontent.com",
  GMAIL_CLIENT_SECRET: "secreto-ficticio",
  GMAIL_REFRESH_TOKEN: "1//permiso-ficticio-de-prueba",
})!;

test("reportes programados: permisos, envío único, reintento y paquete al cerrar", async () => {
  const { db, usar } = await baseErp();
  const servicio = async () => {
    await db.exec("reset role; set role service_role");
    await db.query(
      "select set_config('request.jwt.claim.sub','',false),set_config('request.jwt.claims','',false)",
    );
  };
  const rpc = {
    async rpc(nombre: string, args: Record<string, unknown> = {}) {
      const k = Object.keys(args);
      const tabla = nombre === "reportes_por_enviar_servicio";
      try {
        const r = await db.query<{ r: unknown }>(
          tabla
            ? `select coalesce(jsonb_agg(to_jsonb(x)),'[]') r from public.${nombre}() x`
            : `select public.${nombre}(${k.map((x, i) => `${x} => $${i + 1}`).join(",")}) r`,
          Object.values(args),
        );
        return { data: r.rows[0].r, error: null };
      } catch (e) {
        return { data: null, error: { code: (e as { code: string }).code } };
      }
    },
  };
  const correos: string[] = [];
  let falla = false;
  const google: typeof fetch = async (url, init) => {
    if (String(url).includes("oauth2"))
      return Response.json({ access_token: "acceso-temporal" });
    correos.push(String(init?.body));
    return falla
      ? new Response("", { status: 500 })
      : Response.json({ id: "19a0b1c2d3e4f567" });
  };
  const programar = (reporte: string, frecuencia: string, correo: string) =>
    db.query("select public.programar_reporte_erp($1,$2,$3,$4)", [
      randomUUID(),
      reporte,
      frecuencia,
      correo,
    ]);
  const estados = async () =>
    (
      await db.query<{ reporte: string; estado: string; periodo: string }>(
        "select p.reporte,e.estado,e.periodo from public.reportes_enviados_erp e join public.reportes_programados_erp p on p.id=e.programa_id order by e.registrado",
      )
    ).rows;
  try {
    await usar("caja");
    await assert.rejects(
      programar("cxc", "semanal", "a@example.test"),
      /Acceso denegado/,
    );
    await assert.rejects(
      db.query("select * from public.reportes_por_enviar_servicio()"),
      /permission denied/,
    );
    assert.equal(
      (await db.query("select 1 from public.reportes_programados_erp")).rows
        .length,
      0,
    );
    await usar("admin");
    await db.query(
      "select public.cambiar_regimen_tributario('RMT', date '2026-01-01', 'Inicio de actividades', true)",
    );
    await assert.rejects(
      programar("ventas", "diaria", "a@example.test"),
      /Revisa el reporte/,
    );
    await assert.rejects(
      programar("cxc", "semanal", "a@example.test,b@example.test"),
      /Revisa el reporte/,
    );
    for (const [reporte, r] of Object.entries(reportesProgramables))
      for (const f of r.frecuencias)
        await programar(reporte, f, "Gerencia@Example.test");
    await assert.rejects(
      programar("cxc", "semanal", "gerencia@example.test"),
      /ya está programado/,
    );
    await assert.rejects(
      db.query("select public.datos_reporte_servicio($1)", [randomUUID()]),
      /permission denied/,
    );

    await servicio();
    // Sin correo no se reserva nada.
    assert.equal(
      (await enviarReportesPendientes(rpc, null, google)).estado,
      "sin_correo",
    );
    const total = Object.values(reportesProgramables).reduce(
      (s, r) => s + r.frecuencias.length,
      0,
    );
    let r = await enviarReportesPendientes(rpc, gmail, google);
    await usar("admin");
    // Todos salen menos el resumen (base vacía) y el del contador (sin cierre).
    assert.deepEqual(
      [r.enviados, r.omitidos, r.fallidos, r.inciertos],
      [total - 2, 1, 0, 0],
      JSON.stringify(await estados()),
    );
    assert.match(correos[0], /^To: gerencia@example\.test\r$/m);
    assert.match(correos[0], /filename="cxc-\d{4}-\d{2}-\d{2}\.xlsx"/);

    // Una segunda ejecución del mismo día no repite nada.
    await servicio();
    r = await enviarReportesPendientes(rpc, gmail, google);
    assert.equal(r.enviados + r.omitidos, 0);

    // Al cerrar un mes sale el paquete; al reabrir y cerrar, una versión nueva.
    const mes = "2026-01";
    const cerrar = async () => {
      await usar("admin");
      await db.query("select public.cerrar_periodo_contable_erp($1)", [mes]);
      await servicio();
    };
    await cerrar();
    correos.length = 0;
    r = await enviarReportesPendientes(rpc, gmail, google);
    assert.equal(r.enviados, 1);
    assert.match(correos[0], /filename="contador-2026-01\.xlsx"/);
    await usar("admin");
    await db.query("select public.reabrir_periodo_contable_erp($1,$2)", [
      mes,
      "Faltó una factura",
    ]);
    await cerrar();
    falla = true;
    correos.length = 0;
    r = await enviarReportesPendientes(rpc, gmail, google);
    assert.equal(r.inciertos, 1);
    assert.match(correos[0], /filename="contador-2026-01-v2\.xlsx"/);
    falla = false;
    r = await enviarReportesPendientes(rpc, gmail, google);
    assert.equal(r.enviados, 0, "un resultado incierto no se repite solo");

    // Un fallo anterior al envío sí se reintenta, hasta 7 veces.
    const marcar = async (intentos: number) => {
      await db.exec(
        `reset role; update public.reportes_enviados_erp set estado='fallido', proveedor_id=null, intentos=${intentos} where periodo='2026-01#2'`,
      );
      await servicio();
    };
    await marcar(1);
    r = await enviarReportesPendientes(rpc, gmail, google);
    assert.equal(r.enviados, 1);
    await marcar(7);
    r = await enviarReportesPendientes(rpc, gmail, google);
    assert.equal(r.enviados, 0);

    // Sin un administrador activo no se leen datos.
    await db.exec(
      `reset role; set session_replication_role=replica; update public.perfiles set activo=false where id='${usuariosPrueba.admin}'; set session_replication_role=origin`,
    );
    await marcar(1);
    r = await enviarReportesPendientes(rpc, gmail, google);
    assert.deepEqual([r.enviados, r.fallidos], [0, 1]);
  } finally {
    await db.close();
  }
});

test("reportes programados: sin migración avisa y el resumen solo llega con novedades", async () => {
  const r = await enviarReportesPendientes(
    { rpc: async () => ({ data: null, error: { code: "PGRST202" } }) },
    gmail,
    async () => {
      throw new Error("no debe llamar");
    },
  );
  assert.equal(r.estado, "sin_activar");
  const vacio = {
    fecha: "2026-12-22",
    ventas: 0,
    ventas_total: 0,
    cobros_total: 0,
    cajas_abiertas: 0,
    pagos_vencidos: 0,
    cobros_atrasados: 0,
    stock_critico: 0,
    cotizaciones_por_vencer: 0,
  };
  assert.equal(armarReporte("resumen_diario", "2026-12-23", vacio), "omitir");
  const c = armarReporte("resumen_diario", "2026-12-23", {
    ...vacio,
    ventas: 2,
    ventas_total: 1234.5,
    pagos_vencidos: 80,
  });
  assert.ok(c && c !== "omitir");
  assert.match(c.texto, /Ventas: 2 por S\/ 1,234\.50/);
  assert.match(c.texto, /Pagos vencidos: S\/ 80\.00/);
  assert.doesNotMatch(c.texto, /mínimo|Cajas/);
  assert.equal(armarReporte("cxc", "2026-12-23", {}), null);
  const base = { id: randomUUID(), destinatario: "a@b.pe", confirmacion: "1" };
  assert.ok(
    nuevoPrograma.safeParse({ ...base, programa: "cxc:diaria" }).success,
  );
  assert.equal(
    nuevoPrograma.safeParse({ ...base, programa: "contador:diaria" }).success,
    false,
  );
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex } from "./kardex-fixture.ts";
import {
  autorizadoCron,
  consultarBajaPendiente,
  consultarPendiente,
} from "../src/lib/sistema/cpe/pendientes.ts";
import type { ConfigCpe } from "../src/lib/sistema/cpe/config.ts";
const config: ConfigCpe = {
  proveedor: "pse",
  ambiente: "pruebas",
  url: "https://proveedor.example.com/api",
  token: "token-ficticio",
  series: { factura: "F001", boleta: "B001" },
  seriesNota: { factura: "FC01", boleta: "BC01" },
  primerNumero: 1,
};
const cpe = {
  id: "00000000-0000-4000-8000-000000009001",
  tipo: "factura" as const,
  serie: "F001",
  numero: 1,
  fecha_emision: "2026-12-10",
};
test("PT-14.4: cron exige secreto y consulta nunca emite", async () => {
  const s = "x".repeat(32);
  assert.equal(autorizadoCron("Bearer " + s, s), true);
  assert.equal(autorizadoCron("Bearer " + s, undefined), false);
  assert.equal(autorizadoCron("Bearer " + s + "x", s), false);
  const fake: typeof fetch = async (_url, init) => {
    assert.equal(
      JSON.parse(String(init?.body)).operacion,
      "consultar_comprobante",
    );
    return new Response(
      JSON.stringify({
        tipo_de_comprobante: 1,
        serie: "F001",
        numero: 1,
        aceptada_por_sunat: true,
        sunat_responsecode: "0",
      }),
    );
  };
  assert.equal(
    (await consultarPendiente(config, cpe, fake)).estado,
    "aceptado",
  );
  assert.equal(
    (
      await consultarPendiente(
        config,
        cpe,
        async () =>
          new Response(JSON.stringify({ error: "token inválido" }), {
            status: 401,
          }),
      )
    ).estado,
    "incierto",
  );
  await assert.rejects(
    consultarPendiente({ ...config, proveedor: "simulado" }, cpe, fake),
    /PSE real/,
  );
});
test("PT-14.4: cola exclusiva servicio, no expone datos a usuarios", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    for (const rol of ["admin", "caja", "vendedor", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        db.query(
          "select * from public.pendientes_fiscales_servicio('pruebas')",
        ),
        /permission denied/,
      );
    }
    await superusuario();
    await db.exec("set role service_role");
    const r = await db.query(
      "select * from public.pendientes_fiscales_servicio('pruebas')",
    );
    assert.equal(r.rows.length, 0);
  } finally {
    await db.close();
  }
});
test("PT-14.2: la consulta automática de bajas solo consulta y no reenvía", async () => {
  const fake: typeof fetch = async (_url, init) => {
    assert.equal(
      JSON.parse(String(init?.body)).operacion,
      "consultar_anulacion",
    );
    return new Response(
      JSON.stringify({
        tipo_de_comprobante: 1,
        serie: "F001",
        numero: 1,
        aceptada_por_sunat: true,
        sunat_responsecode: "0",
        sunat_ticket_numero: "1700000000009",
      }),
    );
  };
  const ok = await consultarBajaPendiente(config, cpe, fake);
  assert.deepEqual([ok.estado, ok.ticket], ["aceptado", "1700000000009"]);
  assert.equal(
    (
      await consultarBajaPendiente(
        config,
        cpe,
        async () => new Response("{}", { status: 503 }),
      )
    ).estado,
    "incierto",
  );
  await assert.rejects(
    consultarBajaPendiente({ ...config, proveedor: "simulado" }, cpe, fake),
    /PSE real/,
  );
});
test("PT-14.2: cola de bajas exclusiva del servidor", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    for (const rol of ["admin", "caja", "vendedor", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        db.query("select * from public.bajas_pendientes_servicio('pruebas')"),
        /permission denied/,
      );
    }
    await superusuario();
    await db.exec("set role service_role");
    assert.equal(
      (
        await db.query(
          "select * from public.bajas_pendientes_servicio('pruebas')",
        )
      ).rows.length,
      0,
    );
  } finally {
    await db.close();
  }
});

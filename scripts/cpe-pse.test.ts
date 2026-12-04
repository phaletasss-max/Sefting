import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import { leerConfigCpe } from "../src/lib/sistema/cpe/config.ts";
import {
  interpretarRespuesta,
  llamarProveedor,
  payloadConsulta,
  payloadEmision,
  payloadNotaCredito,
  respuestaSimulada,
  type Comprobante,
} from "../src/lib/sistema/cpe/pse.ts";
import { ventaParaDocumento } from "../src/lib/sistema/documentos-venta/desde-venta.ts";
import { revisarVenta } from "../src/lib/sistema/documentos-venta/modelo.ts";

const base = {
  CPE_ESTABLECIMIENTO: "0000",
  SUPABASE_SERVICE_ROLE_KEY: "clave-servicio",
  CPE_SERIE_FACTURA: "F001",
  CPE_SERIE_BOLETA: "B001",
};
const cpe: Comprobante = {
  id: "00000000-0000-4000-8000-00000000d001",
  tipo: "factura",
  serie: "F001",
  numero: 7,
  fecha_emision: "2026-12-03",
};

test("la configuración valida el modo, el ambiente y no expone el token", () => {
  const apagado = leerConfigCpe({});
  assert.equal(apagado.listo, false);
  assert.ok(
    !apagado.listo &&
      apagado.faltantes.some((f) => f.startsWith("CPE_PROVEEDOR")),
  );

  const simulado = leerConfigCpe({
    ...base,
    CPE_PROVEEDOR: "simulado",
    CPE_AMBIENTE: "produccion",
  });
  assert.ok(simulado.listo);
  assert.equal(simulado.listo && simulado.config.ambiente, "pruebas");
  assert.equal(simulado.listo && simulado.config.token, null);

  const secreto = "tok_secreto_123456";
  assert.deepEqual(simulado.listo && simulado.config.seriesNota, {
    factura: "FC01",
    boleta: "BC01",
  });
  const serieRepetida = leerConfigCpe({
    ...base,
    CPE_PROVEEDOR: "simulado",
    CPE_SERIE_NC_FACTURA: "F001",
  });
  assert.ok(
    !serieRepetida.listo &&
      serieRepetida.faltantes.some((f) => f.startsWith("CPE_SERIE_NC_FACTURA")),
  );

  const pseIncompleto = leerConfigCpe({
    ...base,
    CPE_PROVEEDOR: "pse",
    CPE_API_URL: "http://inseguro.pe/api",
    CPE_API_TOKEN: secreto,
  });
  assert.equal(pseIncompleto.listo, false);
  assert.ok(!JSON.stringify(pseIncompleto).includes(secreto));

  const pse = leerConfigCpe({
    ...base,
    CPE_PROVEEDOR: "pse",
    CPE_AMBIENTE: "produccion",
    CPE_API_URL: "https://api.proveedor.pe/api/v1/abc",
    CPE_API_TOKEN: secreto,
    CPE_PRIMER_NUMERO: "120",
  });
  assert.ok(pse.listo);
  assert.deepEqual(
    pse.listo && [pse.config.ambiente, pse.config.primerNumero],
    ["produccion", 120],
  );
  assert.equal(
    leerConfigCpe({
      ...base,
      CPE_PROVEEDOR: "simulado",
      CPE_SERIE_BOLETA: "F001",
    }).listo,
    false,
  );
});

test("el payload cuadra con los totales y las respuestas se clasifican con prudencia", async () => {
  const venta = ventaParaDocumento(
    {
      venta: {
        id: cpe.id,
        numero: 9,
        cliente: "Cliente",
        documento: null,
        placa: "ABC123",
        subtotal: 186.44,
        igv: 33.56,
        total: 220,
        registrada: "2026-12-03T15:00:00Z",
        anulada: null,
        telefono: null,
        atendido_por: null,
      },
      items: [
        {
          orden: 1,
          tipo: "servicio",
          descripcion: "Mano de obra",
          cantidad: 1,
          subtotal: 50.85,
          unidad: null,
        },
        {
          orden: 2,
          tipo: "repuesto",
          descripcion: "Aceite",
          cantidad: 2,
          subtotal: 135.59,
          unidad: "UND",
        },
      ],
      cobros: [{ importe: 220, medio: "tarjeta" }],
      devuelto: 0,
      emisor: {
        nombre: "Sefting S.A.C.",
        nombre_comercial: "Sefting",
        ruc: "20123456786",
        direccion: "Av. Uno",
        telefono: "",
        correo: "",
      },
      cpe: {
        tipo: "factura",
        serie: "F001",
        numero: 7,
        estado: "preparado",
        ambiente: "pruebas",
        receptor: "Empresa SAC",
        documento: "20999999990",
        direccion: "Calle Dos",
        fecha_emision: "2026-12-03",
        pdf: null,
      },
    },
    "factura",
    { establecimiento: "0000" },
  );
  assert.deepEqual(revisarVenta("factura", venta), []);
  const p = payloadEmision(cpe, venta) as {
    items: {
      subtotal: string;
      igv: string;
      total: string;
      valor_unitario: number;
      cantidad: number;
    }[];
    total_gravada: string;
    total_igv: string;
    total: string;
    fecha_de_emision: string;
    cliente_tipo_de_documento: string;
    tipo_de_comprobante: number;
    codigo_unico: string;
  };
  const suma = (k: "subtotal" | "igv" | "total") =>
    p.items.reduce((s, i) => s + Math.round(Number(i[k]) * 100), 0);
  assert.equal(suma("subtotal"), Math.round(Number(p.total_gravada) * 100));
  assert.equal(suma("igv"), Math.round(Number(p.total_igv) * 100));
  assert.equal(suma("total"), Math.round(Number(p.total) * 100));
  assert.equal(p.fecha_de_emision, "03-12-2026");
  assert.equal(p.cliente_tipo_de_documento, "6");
  assert.equal(p.tipo_de_comprobante, 1);
  assert.equal(p.codigo_unico, cpe.id);
  assert.equal(p.items[1].valor_unitario, 67.795);
  assert.deepEqual(payloadConsulta(cpe), {
    operacion: "consultar_comprobante",
    tipo_de_comprobante: 1,
    serie: "F001",
    numero: 7,
  });

  const notaCredito: Comprobante = {
    id: "00000000-0000-4000-8000-00000000d099",
    tipo: "nota_credito",
    serie: "FC01",
    numero: 3,
    fecha_emision: "2026-12-04",
  };
  const nc = payloadNotaCredito(
    notaCredito,
    cpe,
    "01",
    "Anulación de la operación",
    venta,
  ) as typeof p & Record<string, unknown>;
  assert.equal(nc.tipo_de_comprobante, 3);
  assert.equal(nc.documento_que_se_modifica_tipo, 1);
  assert.equal(nc.documento_que_se_modifica_serie, "F001");
  assert.equal(nc.documento_que_se_modifica_numero, 7);
  assert.equal(nc.tipo_de_nota_de_credito, 1);
  assert.equal(nc.total, p.total);
  assert.equal(nc.codigo_unico, notaCredito.id);
  assert.throws(() => payloadNotaCredito(cpe, notaCredito, "01", "x", venta));
  const simuladaNota = interpretarRespuesta(
    notaCredito,
    200,
    respuestaSimulada(notaCredito).body,
  );
  assert.equal(simuladaNota.estado, "aceptado");
  assert.match(simuladaNota.mensaje, /Nota de crédito FC01-3/);

  const ok = { tipo_de_comprobante: 1, serie: "F001", numero: 7 };
  const aceptado = interpretarRespuesta(cpe, 200, {
    ...ok,
    aceptada_por_sunat: true,
    sunat_responsecode: "0",
    sunat_description: "La Factura numero F001-7, ha sido aceptada",
    codigo_hash: "abc=",
    enlace_del_pdf: "https://api.proveedor.pe/x.pdf",
    enlace_del_xml: "javascript:alert(1)",
  });
  assert.deepEqual(
    [aceptado.estado, aceptado.codigo, aceptado.pdf, aceptado.xml],
    ["aceptado", "0", "https://api.proveedor.pe/x.pdf", null],
  );
  assert.equal(
    interpretarRespuesta(cpe, 200, {
      ...ok,
      numero: 8,
      aceptada_por_sunat: true,
      sunat_responsecode: "0",
    }).estado,
    "incierto",
  );
  assert.equal(
    interpretarRespuesta(cpe, 0, { error: "timeout" }).estado,
    "incierto",
  );
  assert.equal(interpretarRespuesta(cpe, 502, {}).estado, "incierto");
  assert.equal(
    interpretarRespuesta(cpe, 400, {
      errors: "Este documento ya existe en NubeFacT",
    }).estado,
    "incierto",
  );
  assert.equal(
    interpretarRespuesta(cpe, 422, {
      errors: "El RUC del cliente no es válido",
      codigo: 21,
    }).estado,
    "rechazado",
  );
  const rechazo = interpretarRespuesta(cpe, 200, {
    ...ok,
    aceptada_por_sunat: false,
    sunat_responsecode: "2800",
    sunat_description: "Documento del receptor inválido",
  });
  assert.deepEqual([rechazo.estado, rechazo.codigo], ["rechazado", "2800"]);
  assert.equal(
    interpretarRespuesta(cpe, 200, { ...ok, aceptada_por_sunat: false }).estado,
    "pendiente",
  );
  const sim = respuestaSimulada(cpe);
  assert.equal(
    interpretarRespuesta(cpe, sim.status, sim.body).estado,
    "aceptado",
  );

  const config = {
    proveedor: "pse" as const,
    ambiente: "pruebas" as const,
    url: "https://api.proveedor.pe/api/v1/abc",
    token: "tok_123456789",
    series: { factura: "F001", boleta: "B001" },
    seriesNota: { factura: "FC01", boleta: "BC01" },
    primerNumero: 1,
  };
  let cabecera = "";
  const json = await llamarProveedor(config, { a: 1 }, (async (
    _url: string,
    init: RequestInit,
  ) => {
    cabecera = new Headers(init.headers).get("Authorization") ?? "";
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }) as typeof fetch);
  assert.deepEqual(json, { status: 200, body: { ok: true } });
  assert.equal(cabecera, 'Token token="tok_123456789"');
  assert.equal(
    (
      await llamarProveedor(config, {}, (async () => {
        throw new Error("red");
      }) as typeof fetch)
    ).status,
    0,
  );
  assert.equal(
    (
      await llamarProveedor(
        config,
        {},
        (async () => new Response("<html>", { status: 200 })) as typeof fetch,
      )
    ).status,
    502,
  );
});

test("solo el servidor registra respuestas y el modo simulado nunca acepta en producción", async () => {
  const db = await PGlite.create();
  const admin = "00000000-0000-4000-8000-000000000501";
  const ventaA = "00000000-0000-4000-8000-00000000e001";
  const ventaB = "00000000-0000-4000-8000-00000000e002";
  const registrar = (
    id: string,
    estado: string,
    codigo: string | null,
    proveedor: string,
  ) =>
    db.query<{ r: boolean }>(
      "select public.registrar_respuesta_cpe($1,$2,$3,'mensaje','hash','https://p/x.pdf',null,null,$4) as r",
      [id, estado, codigo, proveedor],
    );
  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    const migraciones = (await readdir("supabase/migrations"))
      .filter(
        (a) => a.endsWith(".sql") && a <= "20261203001800_respuesta_cpe.sql",
      )
      .sort();
    for (const a of migraciones)
      await db.exec(await readFile(`supabase/migrations/${a}`, "utf8"));
    await db.query("insert into auth.users(id) values ($1)", [admin]);
    await db.query(
      "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,'Admin','admin',false)",
      [admin],
    );
    const ids = (
      await db.query<{ id: string }>(`
        with v as (
          insert into public.ventas_taller(id,cliente,subtotal,igv,registrada_por,solicitud_mostrador) values
            ('${ventaA}','A',100,18,'${admin}','{}'), ('${ventaB}','B',100,18,'${admin}','{}') returning id
        ), s as (
          insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('pruebas','B001',3),('produccion','B001',3) returning 1
        )
        insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por)
        select x.venta, x.amb, 'boleta', 'B001', x.n, 'enviando', 'Cliente', '12345678', '', current_date, '${admin}'
        from (values ('${ventaA}'::uuid,'pruebas',1), ('${ventaB}'::uuid,'produccion',2)) x(venta,amb,n)
        cross join (select count(*) from s) _ order by x.n
        returning id`)
    ).rows.map((r) => r.id);
    const [pruebas, produccion] = ids;

    await db.exec("set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [admin, JSON.stringify({ aal: "aal2" })],
    );
    await assert.rejects(
      () => registrar(pruebas, "aceptado", "0", "pse"),
      /permission denied/,
    );
    assert.equal(
      (await db.query("select * from public.cpe_por_consultar()")).rows.length,
      2,
    );

    await db.exec("reset role; set role service_role");
    await assert.rejects(
      () => registrar(produccion, "aceptado", "0", "simulado"),
      /solo opera en el ambiente de pruebas/,
    );
    await assert.rejects(
      () => registrar(pruebas, "aceptado", "99", "pse"),
      /Estado fiscal inválido/,
    );
    assert.equal(
      (await registrar(pruebas, "incierto", null, "pse")).rows[0].r,
      true,
    );
    assert.equal(
      (await registrar(pruebas, "aceptado", "0", "simulado")).rows[0].r,
      true,
    );
    assert.equal(
      (await registrar(pruebas, "rechazado", "2800", "pse")).rows[0].r,
      false,
    );
    await db.exec("reset role");
    const fila = (
      await db.query<{
        estado: string;
        mensaje: string;
        hash: string;
        pdf: string;
        proveedor: string;
      }>(
        "select estado,mensaje,hash,pdf,proveedor from public.cpe_ventas_erp where id=$1",
        [pruebas],
      )
    ).rows[0];
    assert.deepEqual(fila, {
      estado: "aceptado",
      mensaje: "mensaje",
      hash: "hash",
      pdf: "https://p/x.pdf",
      proveedor: "simulado",
    });
  } finally {
    await db.close();
  }
});

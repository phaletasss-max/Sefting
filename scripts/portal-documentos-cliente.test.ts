import assert from "node:assert/strict";
import { test } from "node:test";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { prepararTaller } from "./taller-fixture.ts";
import {
  datosActaVisita,
  type DatosActaVisita,
} from "../src/lib/sistema/actas.ts";
import { renderActa } from "../src/lib/sistema/actas-pdf.ts";
import { documentosOrdenPublica } from "../src/lib/sistema/enlace-cliente.ts";

const hash = () => createHash("sha256").update(randomBytes(32)).digest("hex");

test("PT-25.2: el portal entrega solo las fotos autorizadas, cotizaciones enviadas y el acta enmascarada", async () => {
  const { db, ids, como, uno, ingresar, orden } = await prepararTaller();
  const server = () =>
    db.exec(
      "reset role; select set_config('request.jwt.claim.sub','',false); set role service_role",
    );
  const docs = (h: string, ip = "192.0.2.20") =>
    uno<Record<string, unknown> | null>(
      "select public.documentos_orden_publica($1,$2::inet) r",
      [h, ip],
    );
  const acta = (h: string, tipo: string) =>
    uno<Record<string, unknown> | null>(
      "select public.acta_orden_publica($1,'192.0.2.21'::inet,$2) r",
      [h, tipo],
    );
  try {
    const va = (await ingresar())!,
      vb = (await ingresar())!;
    const a = (await orden(va))!,
      b = (await orden(vb))!;
    const ha = hash(),
      hb = hash();
    await como("vendedor");
    await db.query("select public.emitir_enlace_portal_erp($1,$2)", [a, ha]);
    await db.query("select public.emitir_enlace_portal_erp($1,$2)", [b, hb]);

    // Datos de prueba directos (superusuario): fotos, cotizaciones, acta de salida y documento.
    await db.exec("reset role");
    const visita = async (v: string) =>
      (
        await db.query<{ vehiculo_id: string; cliente_id: string }>(
          "select vehiculo_id::text, cliente_id::text from public.visitas where id=$1",
          [v],
        )
      ).rows[0];
    const A = await visita(va),
      B = await visita(vb);
    await db.query(
      "update public.clientes set documento='45678912' where id=$1",
      [A.cliente_id],
    );
    const foto = async (
      v: string,
      vehiculo: string,
      momento: string,
      tipo: string,
      visible: boolean,
      anulada = false,
    ) => {
      const ruta = `vehiculo/${vehiculo}/foto-${randomUUID()}.jpg`;
      await db.query(
        "insert into storage.objects(bucket_id,name,owner_id,metadata) values('evidencias',$1,$2,$3)",
        [ruta, ids.vendedor, { mimetype: "image/jpeg", size: 1000 }],
      );
      await db.query(
        `insert into public.fotos_visita(visita_id,momento,tipo,ruta,bytes,nota,visible_cliente,registrada_por,anulada,motivo_anulacion,anulada_por)
         values($1,$2,$3,$4,1000,'Nota interna del taller',$5,$6,$7,$8,$9)`,
        [
          v,
          momento,
          tipo,
          ruta,
          visible,
          ids.vendedor,
          anulada ? new Date().toISOString() : null,
          anulada ? "Foto equivocada" : null,
          anulada ? ids.admin : null,
        ],
      );
      return ruta;
    };
    const visible1 = await foto(va, A.vehiculo_id, "ingreso", "frente", true);
    const visible2 = await foto(va, A.vehiculo_id, "avance", "dano", true);
    const oculta = await foto(va, A.vehiculo_id, "ingreso", "tablero", false);
    const anulada = await foto(va, A.vehiculo_id, "avance", "dano", true, true);
    const otraOrden = await foto(vb, B.vehiculo_id, "ingreso", "frente", true);
    const cotizacion = (v: typeof A, id: string, estado: string, version = 1) =>
      db.query(
        `insert into public.cotizaciones_erp(numero,version,origen,visita_id,vehiculo_id,cliente_id,estado,subtotal,igv,enviada_en,enviada_por)
         values(9001,$1,'taller',$2,$3,$4,$5,100,18,case when $5<>'borrador' then now() end,case when $5<>'borrador' then $6::uuid end)`,
        [version, id, v.vehiculo_id, v.cliente_id, estado, ids.vendedor],
      );
    await cotizacion(A, va, "enviada", 1);
    await cotizacion(A, va, "borrador", 2);
    await db.query(
      "insert into public.actas(visita_id,vehiculo_id,cliente_id,tipo,kilometraje,observaciones,firmante_nombre,firmante_documento,firmante_calidad,conforme) values($1,$2,$3,'salida',1200,'Entrega conforme','Cliente ficticio','45678912','propietario',true)",
      [va, A.vehiculo_id, A.cliente_id],
    );

    await como("vendedor");
    await assert.rejects(docs(ha), /permission denied/);
    await assert.rejects(acta(ha, "salida"), /permission denied/);

    await server();
    const d = await docs(ha);
    const p = documentosOrdenPublica.safeParse(d);
    assert.ok(p.success, JSON.stringify(d));
    assert.deepEqual(
      p.data.fotos.map((f) => f.ruta),
      [visible1, visible2],
      "solo las fotos vigentes marcadas como visibles, de esta orden",
    );
    const texto = JSON.stringify(d);
    for (const prohibido of [
      oculta,
      anulada,
      otraOrden,
      "Nota interna",
      a,
      b,
      ha,
    ])
      assert.ok(!texto.includes(prohibido), "expone " + prohibido);
    assert.deepEqual(
      p.data.cotizaciones.map((c) => [c.version, c.estado, c.total]),
      [[1, "enviada", 118]],
      "sin borradores",
    );
    assert.ok(p.data.actas.includes("salida"));
    assert.deepEqual(
      documentosOrdenPublica.parse(await docs(hb)).fotos.map((f) => f.ruta),
      [otraOrden],
    );
    assert.equal(await docs(hash()), null);
    assert.equal(await docs("x"), null);

    const datos = await acta(ha, "salida");
    assert.ok(datos);
    const textoActa = JSON.stringify(datos);
    for (const prohibido of ["45678912", "Perfil", ids.vendedor])
      assert.ok(!textoActa.includes(prohibido), "el acta expone " + prohibido);
    assert.ok(textoActa.includes("*****912"), "documento enmascarado");
    const { piezas_retiradas, ...resto } = datos as Record<string, unknown>;
    const parseada = datosActaVisita.parse(
      piezas_retiradas == null ? resto : { ...resto, piezas_retiradas },
    ) as DatosActaVisita;
    assert.equal(parseada.cliente.telefono, null);
    const pdf = Buffer.from(await renderActa(parseada, "salida"));
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.equal(
      await acta(hb, "salida"),
      null,
      "la otra orden no tiene acta de salida",
    );
    assert.equal(await acta(ha, "otro"), null);

    // Revocado: nada.
    await como("admin");
    await db.query("select public.revocar_enlace_portal_erp($1)", [a]);
    await server();
    assert.equal(await docs(ha), null);
    assert.equal(await acta(ha, "salida"), null);

    await db.exec("reset role; set role anon");
    await assert.rejects(docs(hb), /permission denied/);
  } finally {
    await db.close();
  }
});

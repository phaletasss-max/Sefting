import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  configCorreo,
  enviarPdfDocumento,
} from "../src/lib/sistema/correo-cotizacion.ts";
import {
  bandejaCorreos,
  estadoDocumentoCorreo,
  nombreDocumento,
  rangoBandeja,
  rutaDocumento,
} from "../src/lib/sistema/correos-enviados.ts";
import { uuid } from "./kardex-fixture.ts";
import { prepararTaller } from "./taller-fixture.ts";

// Datos ficticios. PT-34.2 y 34.3: documentos por correo y bandeja de envíos.
const sha = "c".repeat(64);
const cliente = "cliente@example.test";
const proveedor = "ventas@proveedor.test";

test("documentos por correo: permisos, destinatario, un envío a la vez y tope diario", async () => {
  const { db, ids, como, uno, ingresar } = await prepararTaller();
  const servicio = () => db.exec("reset role; set role service_role");
  const reservar = (
    clase: string,
    ref: string,
    actor: string,
    correo: string,
    id: string = randomUUID(),
  ) =>
    uno<string>(
      "select public.reservar_correo_documento_servicio($1,$2,$3,$4,$5,$6) r",
      [id, clase, ref, actor, correo, sha],
    );
  const resolver = (id: string, codigo: string | null) =>
    uno<boolean>("select public.resolver_correo_documento_servicio($1,$2) r", [
      id,
      codigo,
    ]);
  const estado = async (clase: string, ref: string) =>
    estadoDocumentoCorreo.parse(
      await uno("select public.estado_correo_documento_erp($1,$2) r", [
        clase,
        ref,
      ]),
    );
  const bandeja = async () =>
    bandejaCorreos.parse(
      await uno(
        "select public.correos_enviados_erp(current_date - 2, current_date + 1) r",
      ),
    );
  const revisar = (id: string, salio: boolean) =>
    db.query("select public.revisar_correo_erp($1,$2)", [id, salio]);
  try {
    const visita = await ingresar();
    await como("vendedor");
    const idCliente = await uno<string>(
      "select cliente_id r from public.visitas where id=$1",
      [visita],
    );
    await db.query(
      "select public.actualizar_contacto_cliente($1,null,$2,null,null,'{}')",
      [idCliente, cliente],
    );

    // Orden de compra: el correo del proveedor lo registra administración.
    const prov = uuid(0x34a1),
      compra = uuid(0x34a2);
    await como("admin");
    await db.query(
      "select public.crear_proveedor_erp($1,'Proveedor Ficticio',null,null)",
      [prov],
    );
    await db.exec("reset role");
    await db.query(
      "insert into public.compras_erp (id,proveedor_id,proveedor_nombre,creada_por) values ($1,$2,'Proveedor Ficticio',$3)",
      [compra, prov, ids.admin],
    );
    await como("vendedor");
    await assert.rejects(
      db.query("select public.definir_correo_proveedor_erp($1,$2)", [
        prov,
        proveedor,
      ]),
      /Acceso denegado|permiso/i,
    );
    await assert.rejects(estado("orden_compra", compra), /Acceso denegado/);
    await como("admin");
    await assert.rejects(
      db.query(
        "select public.definir_correo_proveedor_erp($1,'a@b.pe,c@d.pe')",
        [prov],
      ),
      /correo válido/,
    );
    await db.query("select public.definir_correo_proveedor_erp($1,$2)", [
      prov,
      ` ${proveedor.toUpperCase()} `,
    ]);
    const oc = await estado("orden_compra", compra);
    assert.equal(oc.correo, proveedor);
    assert.match(oc.impedimento!, /aprueba la orden/);
    await servicio();
    await assert.rejects(
      reservar("orden_compra", compra, ids.admin, proveedor),
      /aprueba la orden/,
    );
    await db.exec("reset role");
    await db.query(
      "update public.compras_erp set aprobacion='aprobada' where id=$1",
      [compra],
    );
    await servicio();
    await assert.rejects(
      reservar("orden_compra", compra, ids.vendedor, proveedor),
      /Acceso denegado/,
    );
    const envioOc = await reservar(
      "orden_compra",
      compra,
      ids.admin,
      proveedor,
    );
    assert.equal(await resolver(envioOc, randomUUID()), true);

    // Actas: una recepción preliminar no es un acta y no se envía.
    await como("mecanico");
    await assert.rejects(estado("estado_cuenta", idCliente), /Acceso denegado/);
    await como("vendedor");
    assert.match(
      (await estado("acta_salida", visita)).impedimento!,
      /salida todavía no existe/,
    );
    assert.match(
      (await estado("acta_ingreso", visita)).impedimento!,
      /ingreso todavía no se emite/,
    );
    await db.exec("reset role; set session_replication_role = replica");
    await db.query(
      `update public.actas set revision='{"items":{}}' where visita_id=$1 and tipo='ingreso'`,
      [visita],
    );
    await db.exec("set session_replication_role = origin");
    await como("vendedor");
    const acta = await estado("acta_ingreso", visita);
    assert.deepEqual([acta.impedimento, acta.correo], [null, cliente]);

    // Estado de cuenta: solo el servidor reserva, y solo al correo registrado.
    await assert.rejects(
      reservar("estado_cuenta", idCliente, ids.vendedor, cliente),
      /permission denied/,
    );
    await servicio();
    await assert.rejects(
      reservar("estado_cuenta", idCliente, ids.mecanico, cliente),
      /Acceso denegado/,
    );
    await assert.rejects(
      reservar("estado_cuenta", idCliente, ids.vendedor, "otro@example.test"),
      /Cambió el destinatario/,
    );
    await assert.rejects(
      reservar("otra_clase", idCliente, ids.admin, cliente),
      /Acceso denegado/,
    );
    const e1 = await reservar(
      "estado_cuenta",
      idCliente,
      ids.vendedor,
      cliente,
    );
    await assert.rejects(
      reservar("estado_cuenta", idCliente, ids.admin, cliente),
      /envío en curso/,
    );
    await como("admin");
    await assert.rejects(revisar(e1, true), /no está por revisar/);
    await servicio();
    assert.equal(await resolver(e1, null), true);
    assert.equal(await resolver(e1, randomUUID()), false, "resultado final");
    const e2 = await reservar("estado_cuenta", idCliente, ids.admin, cliente);
    await resolver(e2, randomUUID());
    const e3 = await reservar("estado_cuenta", idCliente, ids.admin, cliente);
    await assert.rejects(
      reservar("estado_cuenta", idCliente, ids.admin, cliente),
      /envío en curso/,
    );

    // Una reserva que quedó a medias pasa a «por revisar»; lo que no salió libera el tope.
    await db.exec("reset role");
    await db.query(
      "update privado.correos_documento_erp set registrada = registrada - interval '11 minutes' where id=$1",
      [e3],
    );
    await como("vendedor");
    await assert.rejects(bandeja(), /Acceso denegado/);
    await assert.rejects(revisar(e3, false), /Acceso denegado/);
    await como("admin");
    const inciertos = (await bandeja()).filas.filter(
      (f) => f.estado === "incierto",
    );
    assert.deepEqual(inciertos.map((f) => f.id).sort(), [e1, e3].sort());
    await revisar(e1, true);
    await revisar(e3, false);
    await assert.rejects(revisar(e3, true), /no está por revisar/);
    await servicio();
    assert.equal(
      await resolver(e3, randomUUID()),
      false,
      "una respuesta tardía no cambia lo revisado",
    );
    const e4 = await reservar("estado_cuenta", idCliente, ids.admin, cliente);
    await resolver(e4, randomUUID());
    // El tope cuenta e1, e2 y e4; e3 no salió.
    await assert.rejects(
      reservar("estado_cuenta", idCliente, ids.admin, cliente),
      /3 veces hoy/,
    );
    await como("admin");
    const filas = (await bandeja()).filas;
    const de = (id: string) => filas.find((f) => f.id === id)!;
    assert.deepEqual(
      [e1, e2, e3, e4, envioOc].map((id) => de(id).estado),
      ["confirmado", "aceptado", "no_enviado", "aceptado", "aceptado"],
    );
    assert.equal(de(e1).destinatario, cliente);
    assert.ok(de(e1).pedido_por);
    assert.match(de(envioOc).documento!, /^OC-\d+ · Proveedor Ficticio$/);
    await db.exec("reset role");
    assert.equal(
      await uno<number>(
        "select count(*)::int r from public.auditoria where tabla='revisiones_correo_erp'",
      ),
      2,
    );
  } finally {
    await db.close();
  }
});

test("bandeja: una cotización que no salió se puede enviar otra vez y un reporte vuelve a la cola", async () => {
  const { db, ids, como, uno, ingresar } = await prepararTaller();
  const q = uuid(0x34b1);
  const lista = async () =>
    bandejaCorreos.parse(
      await uno(
        "select public.correos_enviados_erp(current_date - 2, current_date + 1) r",
      ),
    ).filas;
  try {
    const visita = await ingresar();
    await como("vendedor");
    const idCliente = await uno<string>(
      "select cliente_id r from public.visitas where id=$1",
      [visita],
    );
    await db.query(
      "select public.actualizar_contacto_cliente($1,null,$2,null,null,'{}')",
      [idCliente, cliente],
    );
    await db.query(
      "select public.crear_cotizacion($1,$2,null,null,7,'','',$3::jsonb)",
      [
        q,
        visita,
        JSON.stringify([
          {
            producto_id: null,
            tipo: null,
            descripcion: "Servicio ficticio",
            unidad: "SERV",
            cantidad: "1",
            precio: "118",
            descuento: "0",
            afectacion: "gravado",
          },
        ]),
      ],
    );
    await db.query("select public.enviar_cotizacion($1)", [q]);
    const revision = await uno<number>(
      "select revision r from public.cotizaciones_erp where id=$1",
      [q],
    );
    const reservar = async (id: string) => {
      await db.exec("reset role; set role service_role");
      return uno<string>(
        "select public.reservar_correo_cotizacion_servicio($1,$2,$3,$4,$5,$6) r",
        [id, q, ids.admin, revision, cliente, sha],
      );
    };
    const resolver = (id: string, p: string | null) =>
      uno("select public.resolver_correo_cotizacion_servicio($1,$2) r", [
        id,
        p,
      ]);
    const [a, b] = [uuid(0x34b2), uuid(0x34b3)];
    await reservar(a);
    await resolver(a, null);
    await assert.rejects(reservar(b), /intento registrado/);
    await como("admin");
    assert.match((await lista())[0].documento!, /^COT-\d+ v1$/);
    await db.query("select public.revisar_correo_erp($1,false)", [a]);
    const actual = () =>
      uno<{ estado: string } | null>(
        "select public.estado_correo_cotizacion_erp($1) r",
        [q],
      );
    assert.equal(await actual(), null, "la pantalla vuelve a ofrecer el envío");
    await reservar(b);
    await resolver(b, null);
    await como("admin");
    await db.query("select public.revisar_correo_erp($1,true)", [b]);
    assert.equal((await actual())?.estado, "aceptado");
    await assert.rejects(reservar(uuid(0x34b4)), /intento registrado/);

    // Reporte automático incierto: si no salió, la tarea diaria lo toma de nuevo.
    await como("admin");
    const programa = uuid(0x34b5);
    await db.query(
      "select public.programar_reporte_erp($1,'cxc','diaria','gerencia@example.test')",
      [programa],
    );
    await db.exec("reset role; set role service_role");
    const pendiente = () =>
      uno<{ periodo: string } | null>(
        "select (select to_jsonb(x) from public.reportes_por_enviar_servicio() x) r",
      );
    const periodo = (await pendiente())!.periodo;
    const envio = await uno<string>(
      "select public.reservar_reporte_servicio($1,$2) r",
      [programa, periodo],
    );
    await db.query(
      "select public.resolver_reporte_servicio($1,'incierto',null,null)",
      [envio],
    );
    assert.equal(await pendiente(), null);
    await como("admin");
    const fila = (await lista()).find((f) => f.id === envio)!;
    assert.equal(fila.estado, "incierto");
    assert.match(
      nombreDocumento(fila),
      /^Cuentas por cobrar · \d\d\/\d\d\/\d{4}$/,
    );
    await db.query("select public.revisar_correo_erp($1,false)", [envio]);
    assert.equal(
      (await lista()).find((f) => f.id === envio)!.estado,
      "no_enviado",
    );
    await db.exec("reset role; set role service_role");
    assert.equal((await pendiente())?.periodo, periodo);
  } finally {
    await db.close();
  }
});

test("documento por correo: adjunto, nombre de archivo, rutas y rango de la bandeja", async () => {
  const config = configCorreo({
    SEFTING_CORREO_HABILITADO: "1",
    SEFTING_CORREO_FROM: "erp@example.test",
    SEFTING_CORREO_API_KEY: "re_ficticio123",
  })!;
  const id = randomUUID(),
    codigo = randomUUID();
  const datos = {
    id,
    to: cliente,
    asunto: "Acta de ingreso · ABC123",
    archivo: "acta-ingreso-ABC123.pdf",
    text: "Adjuntamos el acta",
    pdf: new TextEncoder().encode("%PDF-1.7 ficticio"),
  };
  let llamadas = 0;
  const fake: typeof fetch = async (_url, init) => {
    llamadas++;
    assert.equal(
      new Headers(init?.headers).get("Idempotency-Key"),
      "sefting-documento/" + id,
    );
    const body = JSON.parse(String(init?.body));
    assert.equal(body.attachments[0].filename, datos.archivo);
    return Response.json({ id: codigo });
  };
  assert.equal(await enviarPdfDocumento(config, datos, fake), codigo);
  assert.equal(
    await enviarPdfDocumento(config, { ...datos, archivo: 'a".pdf' }, fake),
    null,
  );
  assert.equal(
    await enviarPdfDocumento(
      config,
      { ...datos, pdf: new TextEncoder().encode("<html>") },
      fake,
    ),
    null,
  );
  assert.equal(llamadas, 1);

  const ruta = (clase: string) => rutaDocumento({ clase, referencia: id });
  assert.equal(ruta("acta_salida"), `/sistema/taller/visita/${id}`);
  assert.equal(ruta("comprobante"), `/sistema/ventas/${id}`);
  assert.equal(ruta("reporte"), "/sistema/reportes/programados");
  assert.deepEqual(rangoBandeja({ desde: "", hasta: "" }, "2026-12-24"), {
    desde: "2026-11-24",
    hasta: "2026-12-24",
  });
  assert.deepEqual(
    rangoBandeja({ desde: "2026-12-30", hasta: "" }, "2026-12-24"),
    { desde: "2026-12-30", hasta: "2026-12-30" },
  );
});

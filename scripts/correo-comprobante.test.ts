import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";

// Datos ficticios. PT-26.3: envío por correo del comprobante aceptado.

test("correo del comprobante: destinatario registrado, aceptado, en curso y tope de 3", async () => {
  const { db, usar } = await baseErp();
  const { admin, caja } = usuariosPrueba;
  const venta = "00000000-0000-4000-8000-0000000026c1",
    pendiente = "00000000-0000-4000-8000-0000000026c2";
  const sha = "b".repeat(64);
  const id = (n: number) => `00000000-0000-4000-8000-0000000026d${n}`;
  const reservar = (n: number, actor: string, correo: string, v = venta) =>
    db.query<{ r: string }>(
      "select public.reservar_correo_comprobante_servicio($1,$2,$3,$4,$5) r",
      [id(n), v, actor, correo, sha],
    );
  const resolver = (n: number, proveedor: string | null) =>
    db.query<{ r: boolean }>(
      "select public.resolver_correo_comprobante_servicio($1,$2) r",
      [id(n), proveedor],
    );
  try {
    await db.exec(`
      insert into public.clientes(nombre,documento,correo) values ('Cliente Ficticio SAC','20000000002','cliente@example.test');
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada_por,solicitud_mostrador) values
        ('${venta}','Cliente Ficticio SAC','20000000002',100,18,'${admin}','[]'),
        ('${pendiente}','Cliente Ficticio SAC','20000000002',100,18,'${admin}','[]');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('pruebas','F001',3);
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por) values
        ('${venta}','pruebas','factura','F001',1,'aceptado','Cliente Ficticio SAC','20000000002','Calle 1',(now() at time zone 'America/Lima')::date,'${admin}'),
        ('${pendiente}','pruebas','factura','F001',2,'pendiente','Cliente Ficticio SAC','20000000002','Calle 2',(now() at time zone 'America/Lima')::date,'${admin}');
    `);

    for (const rol of ["vendedor", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        db.query("select public.estado_correo_comprobante_erp($1)", [venta]),
        /Acceso denegado/,
      );
    }
    await usar("caja");
    const estado = (
      await db.query<{ r: { correo: string; envios: unknown[] } }>(
        "select public.estado_correo_comprobante_erp($1) r",
        [venta],
      )
    ).rows[0].r;
    assert.deepEqual(estado, { correo: "cliente@example.test", envios: [] });
    await assert.rejects(
      reservar(1, caja, "cliente@example.test"),
      /permission denied/,
    );

    await db.exec("reset role; set role service_role");
    await assert.rejects(
      reservar(1, usuariosPrueba.vendedor, "cliente@example.test"),
      /Acceso denegado/,
    );
    await assert.rejects(
      reservar(1, caja, "otro@example.test"),
      /Cambió el destinatario/,
    );
    await assert.rejects(
      reservar(1, caja, "cliente@example.test", pendiente),
      /aceptado por SUNAT/,
    );
    assert.equal(
      (await reservar(1, caja, "cliente@example.test")).rows[0].r,
      id(1),
    );
    await assert.rejects(
      reservar(2, admin, "cliente@example.test"),
      /envío en curso/,
    );
    assert.equal((await resolver(1, null)).rows[0].r, true);
    assert.equal(
      (await resolver(1, id(9))).rows[0].r,
      false,
      "resultado final",
    );
    await reservar(2, admin, "cliente@example.test");
    await resolver(2, id(8));
    await reservar(3, admin, "cliente@example.test");
    await resolver(3, id(7));
    await assert.rejects(reservar(4, admin, "cliente@example.test"), /3 veces/);

    await usar("admin");
    const envios = (
      await db.query<{ r: { envios: { estado: string }[] } }>(
        "select public.estado_correo_comprobante_erp($1) r",
        [venta],
      )
    ).rows[0].r.envios.map((e) => e.estado);
    assert.deepEqual(envios.sort(), ["aceptado", "aceptado", "incierto"]);
  } finally {
    await db.close();
  }
});

test("correo del comprobante: transporte con copia, simulado sin llamadas", async () => {
  const { configCorreo, enviarPdfComprobante } =
    await import("../src/lib/sistema/correo-cotizacion.ts");
  const base = {
    SEFTING_CORREO_HABILITADO: "1",
    SEFTING_CORREO_FROM: "erp@example.test",
    SEFTING_CORREO_COPIA: "archivo@example.test",
  };
  const id = "00000000-0000-4000-8000-0000000026e1",
    proveedor = "00000000-0000-4000-8000-0000000026e2";
  const datos = {
    id,
    to: "cliente@example.test",
    numeracion: "F001-1",
    tipo: "factura" as const,
    text: "Adjuntamos su factura",
    pdf: new TextEncoder().encode("%PDF-1.7 ficticio"),
  };
  let llamadas = 0;
  const fake: typeof fetch = async (_url, init) => {
    llamadas++;
    const body = JSON.parse(String(init?.body));
    assert.equal(
      new Headers(init?.headers).get("Idempotency-Key"),
      "sefting-comprobante/" + id,
    );
    assert.deepEqual(
      [body.to, body.bcc],
      [["cliente@example.test"], ["archivo@example.test"]],
    );
    assert.equal(body.subject, "Factura electrónica F001-1");
    assert.equal(body.attachments[0].filename, "F001-1.pdf");
    return Response.json({ id: proveedor });
  };
  const sim = configCorreo({ ...base, SEFTING_CORREO_MODO: "simulado" })!;
  assert.equal(await enviarPdfComprobante(sim, datos, fake), null);
  const real = configCorreo({
    ...base,
    SEFTING_CORREO_API_KEY: "re_ficticio123",
  })!;
  assert.equal(
    await enviarPdfComprobante(real, { ...datos, numeracion: "F001" }, fake),
    null,
  );
  assert.equal(await enviarPdfComprobante(real, datos, fake), proveedor);
  assert.equal(llamadas, 1);
});

test("correo del comprobante: el destinatario es el receptor, no el dueño del vehículo", async () => {
  const { db, usar } = await baseErp();
  const { admin } = usuariosPrueba;
  const venta = "00000000-0000-4000-8000-0000000026f1";
  const correo = async () => {
    await usar("admin");
    const r = (
      await db.query<{ r: { correo: string | null } }>(
        "select public.estado_correo_comprobante_erp($1) r",
        [venta],
      )
    ).rows[0].r.correo;
    await db.exec("reset role");
    return r;
  };
  try {
    await db.exec(`
      insert into public.clientes(nombre,documento,correo) values
        ('Dueño Ficticio','12345678','dueno@example.test'),
        ('Empresa Ficticia SAC','20000000009','empresa@example.test');
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada_por,solicitud_mostrador) values
        ('${venta}','Dueño Ficticio','12345678',100,18,'${admin}','[]');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('pruebas','F001',2);
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por) values
        ('${venta}','pruebas','factura','F001',1,'aceptado','Empresa Ficticia SAC','20000000009','Calle 1',(now() at time zone 'America/Lima')::date,'${admin}');
    `);
    assert.equal(await correo(), "empresa@example.test");
    // Documento duplicado con otro formato: sin coincidencia única no hay destinatario.
    await db.exec(
      "insert into public.clientes(nombre,documento,correo) values ('Otra Ficticia','RUC 20000000009','otra@example.test')",
    );
    assert.equal(await correo(), null);
  } finally {
    await db.close();
  }
});

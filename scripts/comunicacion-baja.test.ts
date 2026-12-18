import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import {
  interpretarRespuestaBaja,
  payloadBaja,
  payloadConsultaBaja,
  respuestaSimuladaBaja,
} from "../src/lib/sistema/cpe/pse.ts";

// Datos ficticios. PT-14.2: comunicación de baja de un comprobante aceptado.

test("comunicación de baja: plazo, exclusión con nota de crédito, ticket y anulación", async () => {
  const { db, usar } = await baseErp();
  const admin = usuariosPrueba.admin;
  const [a, b, c, d] = [1, 2, 3, 4].map(
    (n) => `00000000-0000-4000-8000-0000000014b${n}`,
  );
  const preparar = (venta: string, motivo = "Error en la descripción") =>
    db.query<{ r: string }>(
      "select public.preparar_baja_cpe($1,'pruebas',$2) r",
      [venta, motivo],
    );
  const comoServicio = () => db.exec("reset role; set role service_role");
  const responder = (
    id: string,
    estado: string,
    codigo: string | null,
    ticket: string | null = null,
  ) =>
    db.query<{ r: boolean }>(
      "select public.registrar_respuesta_baja_cpe($1,$2,$3,'Respuesta ficticia',$4,null,null,'simulado') r",
      [id, estado, codigo, ticket],
    );
  try {
    await db.exec(`
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada_por,solicitud_mostrador) values
        ('${a}','Cliente A','20000000002',100,18,'${admin}','[]'),
        ('${b}','Cliente B','20000000003',100,18,'${admin}','[]'),
        ('${c}','Cliente C','20000000004',100,18,'${admin}','[]'),
        ('${d}','Cliente D','20000000005',100,18,'${admin}','[]');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('pruebas','F001',5);
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por) values
        ('${a}','pruebas','factura','F001',1,'aceptado','Cliente A','20000000002','Calle 1',(now() at time zone 'America/Lima')::date,'${admin}'),
        ('${b}','pruebas','factura','F001',2,'aceptado','Cliente B','20000000003','Calle 2',(now() at time zone 'America/Lima')::date - 9,'${admin}'),
        ('${c}','pruebas','factura','F001',3,'aceptado','Cliente C','20000000004','Calle 3',(now() at time zone 'America/Lima')::date,'${admin}'),
        ('${d}','pruebas','factura','F001',4,'pendiente','Cliente D','20000000005','Calle 4',(now() at time zone 'America/Lima')::date,'${admin}');
    `);

    for (const rol of ["vendedor", "caja"] as const) {
      await usar(rol);
      await assert.rejects(preparar(a), /Acceso denegado/);
    }
    await usar("admin");
    await assert.rejects(preparar(a, "x"), /motivo de la baja/);
    await assert.rejects(preparar(b), /plazo de 7 días/);
    await assert.rejects(preparar(d), /comprobante aceptado/);
    await assert.rejects(
      db.query(
        "select public.preparar_baja_cpe($1,'produccion','Error de prueba')",
        [a],
      ),
      /otro ambiente/,
    );
    // Con nota de crédito no hay baja, y con baja no hay nota de crédito.
    await db.query(
      "select public.preparar_nota_credito($1,'pruebas','FC01',1,'01','Anulación de la operación')",
      [c],
    );
    await assert.rejects(preparar(c), /tiene una nota de crédito/);

    const id = (await preparar(a)).rows[0].r;
    assert.equal(
      (await preparar(a)).rows[0].r,
      id,
      "la misma baja es idempotente",
    );
    await assert.rejects(preparar(a, "Otro motivo distinto"), /en curso/);
    await assert.rejects(
      db.query(
        "select public.preparar_nota_credito($1,'pruebas','FC01',1,'01','Anulación de la operación')",
        [a],
      ),
      /comunicación de baja/,
    );

    // Mientras la baja no se acepta, la venta no se anula ni recibe cobros.
    await db.exec("reset role");
    await assert.rejects(
      db.query(
        "update public.ventas_taller set anulada=now(),anulada_por=$2,motivo_anulacion='Prueba' where id=$1",
        [a, admin],
      ),
      /comunica su baja/,
    );
    await assert.rejects(
      db.query(
        "insert into public.ventas_taller_cobros(id,venta_id,importe,medio,registrado_por) values (gen_random_uuid(),$1,10,'efectivo',$2)",
        [a, admin],
      ),
      /comunicación de baja/,
    );

    await usar("admin");
    assert.equal(
      (
        await db.query<{ r: boolean }>(
          "select public.iniciar_envio_baja_cpe($1) r",
          [id],
        )
      ).rows[0].r,
      true,
    );
    assert.equal(
      (
        await db.query<{ r: boolean }>(
          "select public.iniciar_envio_baja_cpe($1) r",
          [id],
        )
      ).rows[0].r,
      false,
    );
    assert.equal(
      (
        await db.query<{ r: unknown[] }>(
          "select count(*)::int r from public.bajas_cpe_por_consultar()",
        )
      ).rows[0].r,
      1,
    );
    await assert.rejects(responder(id, "aceptado", "0"), /permission denied/);

    await comoServicio();
    await assert.rejects(
      responder(id, "aceptado", "99"),
      /Estado fiscal inválido/,
    );
    assert.equal(
      (await responder(id, "pendiente", null, "1700000000001")).rows[0].r,
      true,
    );
    assert.equal((await responder(id, "aceptado", "0")).rows[0].r, true);
    assert.equal(
      (await responder(id, "aceptado", "0")).rows[0].r,
      false,
      "estado final",
    );

    await db.exec("reset role");
    const fila = (
      await db.query<{ estado: string; ticket: string; cpe: string }>(
        "select b.estado,b.ticket,c.estado cpe from public.bajas_cpe_erp b join public.cpe_ventas_erp c on c.id=b.cpe_id where b.id=$1",
        [id],
      )
    ).rows[0];
    assert.deepEqual(fila, {
      estado: "aceptado",
      ticket: "1700000000001",
      cpe: "anulado",
    });
    // Con la baja aceptada, la venta sí se anula con el flujo normal.
    await db.query(
      "update public.ventas_taller set anulada=now(),anulada_por=$2,motivo_anulacion='Baja aceptada' where id=$1",
      [a, admin],
    );

    // Una baja rechazada permite preparar otra.
    await usar("admin");
    await db.exec("reset role");
    await db.query(
      "update public.notas_credito_erp set estado='rechazado' where venta_id=$1",
      [c],
    );
    await usar("admin");
    const otra = (await preparar(c)).rows[0].r;
    await db.query("select public.iniciar_envio_baja_cpe($1)", [otra]);
    await comoServicio();
    await responder(otra, "rechazado", "2324");
    await usar("admin");
    assert.notEqual(
      (await preparar(c, "Segundo intento de baja")).rows[0].r,
      otra,
    );

    await usar("mecanico");
    // Mecánico: la política de lectura no le muestra ninguna baja.
    assert.equal(
      (
        await db.query<{ n: number }>(
          "select count(*)::int n from public.bajas_cpe_erp",
        )
      ).rows[0].n,
      0,
    );
  } finally {
    await db.close();
  }
});

test("comunicación de baja: payload, consulta y respuesta del proveedor", () => {
  const cpe = {
    id: "00000000-0000-4000-8000-0000000014c1",
    tipo: "factura" as const,
    serie: "F001",
    numero: 7,
    fecha_emision: "2026-12-18",
  };
  assert.deepEqual(payloadBaja(cpe, "Error en la descripción"), {
    operacion: "generar_anulacion",
    tipo_de_comprobante: 1,
    serie: "F001",
    numero: 7,
    motivo: "Error en la descripción",
    codigo_unico: cpe.id,
  });
  assert.equal(payloadConsultaBaja(cpe).operacion, "consultar_anulacion");
  const simulada = respuestaSimuladaBaja(cpe);
  const ok = interpretarRespuestaBaja(cpe, simulada.status, simulada.body);
  assert.equal(ok.estado, "aceptado");
  assert.equal(ok.codigo, "0");
  assert.match(ok.ticket ?? "", /^SIMULADO/);
  const pendiente = interpretarRespuestaBaja(cpe, 200, {
    tipo_de_comprobante: 1,
    serie: "F001",
    numero: 7,
    sunat_ticket_numero: "1700000000002",
  });
  assert.deepEqual(
    [pendiente.estado, pendiente.ticket],
    ["pendiente", "1700000000002"],
  );
  assert.equal(interpretarRespuestaBaja(cpe, 0, {}).estado, "incierto");
  assert.equal(
    interpretarRespuestaBaja(cpe, 200, {
      tipo_de_comprobante: 1,
      serie: "F001",
      numero: 8,
    }).estado,
    "incierto",
  );
  assert.equal(
    interpretarRespuestaBaja(cpe, 200, {
      tipo_de_comprobante: 1,
      serie: "F001",
      numero: 7,
      sunat_responsecode: "2105",
      sunat_description: "Rechazo ficticio",
    }).estado,
    "rechazado",
  );
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import {
  datosDeclaracion,
  xmlCorresponde,
} from "../src/lib/sistema/emision-manual.ts";

// Clientes y comprobantes ficticios.
const v = (n: number) => `00000000-0000-4000-8000-0000000144c${n}`;

test("emisión manual: se prepara, se registra lo que dio SUNAT y cuenta en Declaración", async () => {
  const { db, usar } = await baseErp();
  const admin = usuariosPrueba.admin;
  const uno = async (sql: string, p: unknown[] = []) =>
    Object.values((await db.query<Record<string, unknown>>(sql, p)).rows[0])[0];
  const preparar = (venta: string, tipo: string, doc: string, dir = "") =>
    uno(
      "select public.preparar_emision_manual_erp($1,$2,'Cliente Ficticio',$3,$4)",
      [venta, tipo, doc, dir],
    );
  const hoy = String(
    await uno("select to_char(now() at time zone 'America/Lima','YYYY-MM-DD')"),
  );
  const registrar = (
    venta: string,
    serie: string,
    numero: number,
    fecha = hoy,
  ) =>
    uno("select public.registrar_emision_manual_erp($1,$2,$3,$4)", [
      venta,
      serie,
      numero,
      fecha,
    ]);
  const declaracion = async () =>
    datosDeclaracion.parse(
      await uno("select public.declaracion_mensual_erp($1)", [hoy.slice(0, 7)]),
    );
  try {
    await db.exec(`
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        ('${v(1)}','Empresa Ficticia SAC','20000000011',1000,180,now(),'${admin}','[]'),
        ('${v(2)}','Persona Ficticia',null,100,18,now(),'${admin}','[]'),
        ('${v(3)}','Sin comprobante',null,50,9,now(),'${admin}','[]');
    `);
    await usar("admin");
    for (const [venta, total] of [
      [v(1), 1180],
      [v(2), 118],
    ] as const)
      await db.exec(`
        reset role;
        insert into public.ventas_taller_cobros(id,venta_id,importe,medio,registrado_por)
          values (gen_random_uuid(),'${venta}',${total},'transferencia','${admin}');
      `);
    for (const rol of ["caja", "vendedor", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        preparar(v(1), "factura", "20000000011", "Calle 1"),
        /Acceso denegado/,
      );
      await assert.rejects(registrar(v(1), "E001", 1), /Acceso denegado/);
      await assert.rejects(
        uno("select public.cambiar_modo_emision_cpe_erp('proveedor')"),
        /Acceso denegado/,
      );
      await assert.rejects(
        uno("select public.guardar_tasa_renta_erp(1.5)"),
        /Acceso denegado/,
      );
    }
    await assert.rejects(declaracion(), /Acceso denegado/);

    await usar("admin");
    assert.deepEqual(await uno("select public.modo_emision_cpe_erp()"), {
      modo: "manual",
      pendientes: 0,
    });
    await uno("select public.cambiar_modo_emision_cpe_erp('proveedor')");
    await assert.rejects(
      preparar(v(2), "boleta", "00000000"),
      /modo proveedor/,
    );
    await uno("select public.cambiar_modo_emision_cpe_erp('manual')");
    await assert.rejects(
      uno("select public.cambiar_modo_emision_cpe_erp('otro')"),
      /Elige el modo/,
    );

    // Validaciones de preparación.
    await assert.rejects(registrar(v(1), "E001", 1), /Prepara primero/);
    await assert.rejects(
      preparar(v(1), "factura", "123", "Calle 1"),
      /RUC de 11/,
    );
    await assert.rejects(
      preparar(v(1), "boleta", "00000000"),
      /más de S\/ 700/,
    );
    await assert.rejects(
      preparar(v(3), "boleta", "00000000"),
      /pagada por completo/,
    );

    // Preparar no emite: sigue sin comprobante y se puede corregir.
    const id = await preparar(v(1), "factura", "20000000012", "Calle 1");
    assert.equal(await preparar(v(1), "factura", "20000000011", "Calle 2"), id);
    assert.equal(
      await uno("select count(*)::int from public.cpe_ventas_erp"),
      0,
    );
    let d = await declaracion();
    assert.equal(d.general.cantidad, 3);
    assert.equal(d.general.total, 1357);
    assert.equal(d.general.sin_emitir, 3);
    assert.equal(d.declaracion.total, 0);
    assert.equal(d.declaracion.renta, null);
    assert.equal(d.filas.find((f) => f.id === v(1))?.situacion, "por_emitir");
    await assert.rejects(
      uno(
        "select public.preparar_cpe_venta($1,'produccion','factura','F001',1,'Empresa','20000000011','Calle 1')",
        [v(1)],
      ),
      /por emitir a mano/,
    );
    await db.exec("reset role");
    await assert.rejects(
      db.query("update public.ventas_taller set anulada=now() where id=$1", [
        v(1),
      ]),
      /por emitir en SUNAT/,
    );
    await usar("admin");

    // Registro con la numeración de SUNAT.
    await assert.rejects(registrar(v(1), "EB01", 1), /serie de una factura/);
    await assert.rejects(registrar(v(1), "E001", 0), /número que dio SUNAT/);
    await assert.rejects(registrar(v(1), "E001", 1, "2999-01-01"), /futura/);
    await assert.rejects(
      registrar(v(1), "E001", 1, "2020-01-01"),
      /anterior a la permitida/,
    );
    const cpe = await registrar(v(1), "e001", 15);
    assert.equal(await registrar(v(1), "E001", 15), cpe);
    await assert.rejects(
      registrar(v(1), "E001", 16),
      /ya tiene un comprobante/,
    );
    await preparar(v(2), "boleta", "00000000");
    await uno(
      "select public.cancelar_emision_manual_erp($1,'Cliente lo pidió')",
      [v(2)],
    );
    await assert.rejects(registrar(v(2), "EB01", 3), /Prepara primero/);
    await preparar(v(2), "boleta", "12345678");
    await registrar(v(2), "EB01", 3);
    await uno(
      "select public.corregir_emision_manual_erp($1,'EB01',4,$2,'Número mal copiado')",
      [v(2), hoy],
    );
    assert.equal(
      await uno("select numero from public.cpe_ventas_erp where venta_id=$1", [
        v(2),
      ]),
      4,
    );

    // Declaración, IGV y renta; misma cifra que el Registro de Ventas.
    await assert.rejects(
      uno("select public.guardar_tasa_renta_erp(45)"),
      /0 a 30/,
    );
    await uno("select public.guardar_tasa_renta_erp(1.5)");
    d = await declaracion();
    assert.deepEqual(
      [
        d.declaracion.base,
        d.declaracion.igv,
        d.declaracion.total,
        d.declaracion.renta,
      ],
      [1100, 198, 1298, 16.5],
    );
    assert.equal(d.general.total_sin_emitir, 59);
    const registro = (await uno("select public.registro_ventas_erp($1)", [
      hoy.slice(0, 7),
    ])) as { total: number };
    assert.equal(Number(registro.total), d.declaracion.total);

    // Lo emitido a mano no se corrige por el proveedor, sino con la nota emitida en SUNAT.
    await assert.rejects(
      uno("select public.preparar_baja_cpe($1,'produccion','Error')", [v(1)]),
      /portal de SUNAT/,
    );
    await uno(
      "select public.registrar_nota_credito_manual_erp($1,'01','Anulación de la operación','E001',2,$2)",
      [v(1), hoy],
    );
    await assert.rejects(
      uno(
        "select public.corregir_emision_manual_erp($1,'E001',17,$2,'Otro número')",
        [v(1), hoy],
      ),
      /nota de crédito/,
    );
    d = await declaracion();
    assert.deepEqual([d.declaracion.notas, d.declaracion.total], [1, 118]);
    assert.equal(d.filas.find((f) => f.id === v(1))?.situacion, "anulado");

    // Solo lectura directa, y solo para admin y caja.
    await assert.rejects(
      db.exec("update public.emisiones_manuales_erp set estado='pendiente'"),
      /permission denied/,
    );
    const visibles = () =>
      uno("select count(*)::int from public.emisiones_manuales_erp");
    await usar("vendedor");
    assert.equal(await visibles(), 0);
    await usar("caja");
    assert.equal(await visibles(), 3);
  } finally {
    await db.close();
  }
});

test("el XML subido debe ser del comprobante registrado", () => {
  const xml = (id: string) =>
    new TextEncoder().encode(
      `<?xml version="1.0"?><Invoice><cbc:UBLVersionID>2.1</cbc:UBLVersionID><cbc:ID>${id}</cbc:ID></Invoice>`,
    );
  assert.equal(xmlCorresponde(xml("E001-15"), "E001", 15), true);
  assert.equal(xmlCorresponde(xml("E001-00000015"), "E001", 15), true);
  assert.equal(xmlCorresponde(xml("E001-16"), "E001", 15), false);
});

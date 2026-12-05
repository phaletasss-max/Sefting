import assert from "node:assert/strict";
import { test } from "node:test";
import { baseErp, usuariosPrueba } from "./erp-prueba-fixture.ts";
import {
  avisoClienteConRuc,
  leerComprobantesPermitidos,
} from "../src/lib/sistema/comprobantes-regimen.ts";

// Datos ficticios. El régimen se registra con su mes de inicio (PT-32.1).

test("con Nuevo RUS no se emiten facturas ni notas de crédito de facturas", async () => {
  const { db, usar } = await baseErp();
  const admin = usuariosPrueba.admin;
  const [a, b, c] = [1, 2, 3].map(
    (n) => `00000000-0000-4000-8000-0000000032a${n}`,
  );
  const permitidos = async () =>
    (
      await db.query<{
        r: {
          regimen: string | null;
          permitidos: string[];
          explicacion: string;
        };
      }>("select public.comprobantes_permitidos_erp() as r")
    ).rows[0].r;
  const preparar = (venta: string, tipo: string, documento: string) =>
    db.query(
      "select public.preparar_cpe_venta($1,'pruebas',$2,$3,1,'Cliente Ficticio',$4,'Calle Ficticia 1')",
      [venta, tipo, tipo === "factura" ? "F001" : "B001", documento],
    );
  const nota = (venta: string) =>
    db.query(
      "select public.preparar_nota_credito($1,'pruebas','FC01',1,'01','Anulación de la operación')",
      [venta],
    );
  try {
    await db.exec(`
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada_por,solicitud_mostrador) values
        ('${a}','Cliente A',null,100,18,'${admin}','[]'),
        ('${b}','Cliente B','20000000002',100,18,'${admin}','[]'),
        ('${c}','Cliente C','20000000003',100,18,'${admin}','[]');
      insert into public.ventas_taller_cobros(id,venta_id,importe,medio,registrado_por) values
        (gen_random_uuid(),'${a}',118,'efectivo','${admin}'),
        (gen_random_uuid(),'${b}',118,'efectivo','${admin}'),
        (gen_random_uuid(),'${c}',118,'efectivo','${admin}');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('pruebas','F001',2);
      -- Factura emitida antes de registrar el régimen.
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por)
        values ('${b}','pruebas','factura','F001',1,'aceptado','Cliente B','20000000002','Calle 1',current_date,'${admin}');
    `);

    await usar("mecanico");
    await assert.rejects(permitidos(), /Acceso denegado/);

    await usar("vendedor");
    const sinRegimen = await permitidos();
    assert.equal(sinRegimen.regimen, null);
    assert.deepEqual(sinRegimen.permitidos, ["boleta", "factura"]);
    assert.match(sinRegimen.explicacion, /no tiene régimen registrado/);

    await usar("admin");
    await db.query(
      "select public.cambiar_regimen_tributario('NRUS', date '2025-01-01', 'Indicación del contador', true)",
    );
    const nrus = await permitidos();
    assert.equal(nrus.regimen, "NRUS");
    assert.deepEqual(nrus.permitidos, ["boleta"]);
    // La interfaz lee la misma respuesta y avisa si el cliente tiene RUC.
    const leido = leerComprobantesPermitidos(nrus);
    assert.deepEqual(leido.permitidos, ["boleta"]);
    assert.match(
      avisoClienteConRuc("20000000002", leido.permitidos) ?? "",
      /no se emite factura/,
    );
    assert.equal(avisoClienteConRuc("12345678", leido.permitidos), null);
    assert.equal(
      avisoClienteConRuc("20000000002", sinRegimen.permitidos),
      null,
    );

    await assert.rejects(
      preparar(a, "factura", "20000000001"),
      /Nuevo RUS no se emiten facturas: emite una boleta/,
    );
    await preparar(a, "boleta", "12345678");
    await assert.rejects(nota(b), /notas de crédito de facturas/);

    await db.exec("reset role");
    await assert.rejects(
      db.query(
        `insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,receptor,documento,direccion,fecha_emision,creado_por)
         values ('${c}','pruebas','factura','F001',9,'Cliente C','20000000003','Calle 3',current_date,'${admin}')`,
      ),
      /Nuevo RUS no se emiten facturas/,
    );

    // Al pasar a otro régimen se vuelven a emitir facturas y sus notas.
    await usar("admin");
    await db.query(
      "select public.cambiar_regimen_tributario('RMT', date_trunc('month', now() at time zone 'America/Lima')::date, 'Cambio indicado por el contador', true)",
    );
    assert.deepEqual((await permitidos()).permitidos, ["boleta", "factura"]);
    await preparar(c, "factura", "20000000003");
    await nota(b);

    await db.exec("reset role");
    const emitidos = await db.query<{ tipo: string }>(
      "select tipo from public.cpe_ventas_erp order by tipo",
    );
    assert.deepEqual(
      emitidos.rows.map((f) => f.tipo),
      ["boleta", "factura", "factura"],
    );
  } finally {
    await db.close();
  }
});

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PDFDocument } from "pdf-lib";
import { createAuthFixture } from "./sistema-auth-fixture.ts";
import {
  datosDocumentoVenta,
  documentosDisponibles,
  ventaParaDocumento,
} from "../src/lib/sistema/documentos-venta/desde-venta.ts";
import { revisarVenta } from "../src/lib/sistema/documentos-venta/modelo.ts";
import {
  renderFactura,
  renderNota,
} from "../src/lib/sistema/documentos-venta/pdf.ts";

test("las ventas se imprimen como nota interna y, con CPE, como boleta o factura", async () => {
  const db = await PGlite.create();
  const admin = "00000000-0000-4000-8000-000000000401";
  const caja = "00000000-0000-4000-8000-000000000402";
  const vendedor = "00000000-0000-4000-8000-000000000403";
  const mecanico = "00000000-0000-4000-8000-000000000404";
  const fiscal = "00000000-0000-4000-8000-00000000c001";
  const interna = "00000000-0000-4000-8000-00000000c002";

  async function autenticar(id: string) {
    await db.exec("reset role; set role authenticated");
    await db.query(
      "select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claims',$2,false)",
      [id, JSON.stringify({ aal: "aal2" })],
    );
  }
  const leer = async (venta: string) =>
    (
      await db.query<{ d: unknown }>(
        "select public.documento_venta_erp($1) as d",
        [venta],
      )
    ).rows[0].d;

  try {
    await db.exec(
      "create role anon; create role authenticated; create role service_role bypassrls;",
    );
    await createAuthFixture(db);
    const migraciones = (await readdir("supabase/migrations"))
      .filter(
        (archivo) =>
          archivo.endsWith(".sql") &&
          archivo <= "20261203001700_documentos_venta.sql",
      )
      .sort();
    for (const archivo of migraciones) {
      await db.exec(await readFile(`supabase/migrations/${archivo}`, "utf8"));
    }
    for (const [id, rol] of [
      [admin, "admin"],
      [caja, "caja"],
      [vendedor, "vendedor"],
      [mecanico, "mecanico"],
    ]) {
      await db.query("insert into auth.users(id) values ($1)", [id]);
      await db.query(
        "insert into public.perfiles (id,nombre,rol,debe_cambiar_password) values ($1,$2,$3,false)",
        [id, `Perfil ${rol}`, rol],
      );
    }
    await db.exec(`
      insert into public.empresa(legacy_id,nombre,nombre_comercial,ruc,direccion,ciudad,telefono,whatsapp,email,rubro,eslogan)
      values ('config-empresa','Sefting S.A.C.','Sefting','20123456786','Av. Ejército 101','Arequipa','054 000000','51987654321','taller@sefting.pe','Taller','');
      insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,precio_minorista)
      values ('P1','Filtro de aceite','Filtros','Bosch','','UND','almacenable',true,29.5);
      insert into public.ventas_taller(id,cliente,documento,subtotal,igv,registrada,registrada_por,solicitud_mostrador) values
        ('${fiscal}','Transportes Uno SAC','20999999990',100,18,now(),'${admin}','{}'),
        ('${interna}','Juan Pérez','12345678',50,9,now(),'${vendedor}','{}');
      insert into public.ventas_taller_items(venta_id,orden,tipo,descripcion,cantidad,precio_unitario,producto_id,almacen,precio_con_igv) values
        ('${fiscal}',1,'servicio','Mantenimiento preventivo 10 000 km',1,100,null,null,null),
        ('${interna}',1,'repuesto','Filtro de aceite',2,25,'P1','A1',29.5);
      insert into public.ventas_taller_cobros(id,venta_id,importe,medio,registrado_por) values
        (gen_random_uuid(),'${fiscal}',118,'tarjeta','${admin}'),
        (gen_random_uuid(),'${interna}',30,'efectivo','${admin}');
      insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('produccion','F001',2);
      insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por)
        values ('${fiscal}','produccion','factura','F001',1,'aceptado','Transportes Uno SAC','20999999990','Calle Dos 202, Arequipa',current_date,'${admin}');
    `);

    await db.exec("set role anon");
    await assert.rejects(() => leer(fiscal), /permission denied/);
    await autenticar(mecanico);
    await assert.rejects(() => leer(fiscal), /Acceso denegado/);

    await autenticar(vendedor);
    const paraVendedor = datosDocumentoVenta.parse(await leer(fiscal));
    assert.equal(paraVendedor.cpe, null);
    assert.deepEqual(documentosDisponibles(paraVendedor), ["nota"]);
    assert.equal(await leer("00000000-0000-4000-8000-00000000ffff"), null);

    await autenticar(caja);
    const datos = datosDocumentoVenta.parse(await leer(fiscal));
    assert.deepEqual(documentosDisponibles(datos), ["nota", "factura"]);
    assert.equal(datos.venta.atendido_por, "Perfil admin");
    assert.throws(
      () => ventaParaDocumento(datos, "boleta"),
      /no tiene ese comprobante/,
    );

    const factura = ventaParaDocumento(datos, "factura", {
      establecimiento: "0000",
    });
    assert.equal(factura.numeracion, "F001-1");
    assert.deepEqual(factura.cliente, {
      nombre: "Transportes Uno SAC",
      documento: "20999999990",
      tipo: "6",
      direccion: "Calle Dos 202, Arequipa",
      telefono: undefined,
      placa: undefined,
    });
    assert.deepEqual(factura.totales, {
      subtotal: 10000,
      igv: 1800,
      total: 11800,
    });
    assert.deepEqual(revisarVenta("factura", factura), []);
    assert.deepEqual(
      revisarVenta("factura", ventaParaDocumento(datos, "factura")),
      ["Código de establecimiento"],
    );

    const interno = datosDocumentoVenta.parse(await leer(interna));
    const nota = ventaParaDocumento(interno, "nota");
    assert.match(nota.numeracion!, /^NV01-\d{6}$/);
    assert.equal(nota.estado, "interno");
    assert.deepEqual(
      [nota.pago.saldo, nota.pago.adelanto, nota.pago.medio],
      [2900, 3000, "efectivo"],
    );
    assert.deepEqual(nota.cliente.tipo, "1");
    assert.equal(nota.lineas[0].unidad, "NIU");

    for (const [pdf, ancho] of [
      [await renderFactura(factura, "a4"), 595.28],
      [await renderNota(nota, "a4"), 595.28],
      [await renderNota(nota, "ticket"), 80 * (72 / 25.4)],
    ] as const) {
      assert.equal(Buffer.from(pdf.subarray(0, 4)).toString(), "%PDF");
      const leido = await PDFDocument.load(pdf);
      assert.ok(leido.getPageCount() >= 1);
      assert.ok(Math.abs(leido.getPage(0).getWidth() - ancho) < 0.5);
    }
  } finally {
    await db.close();
  }
});

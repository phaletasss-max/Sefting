import assert from "node:assert/strict";
import { test } from "node:test";
import { baseKardex, comprar, uuid } from "./kardex-fixture.ts";
import { prepararPayloadNcParcial } from "../src/lib/sistema/cpe/nota-parcial.ts";
import {
  datosDocumentoVenta,
  ventaParaDocumento,
} from "../src/lib/sistema/documentos-venta/desde-venta.ts";

// Datos ficticios. PT-09.3: devolución parcial de una venta con factura aceptada.

test("NC parcial: la devolución con comprobante se ejecuta solo con su nota aceptada", async () => {
  const { db, usar, superusuario } = await baseKardex();
  const venta = uuid(0x9301),
    solicitud = uuid(0x9302);
  const uno = async <T>(sql: string, valores: unknown[] = []) =>
    (await db.query<{ r: T }>(sql, valores)).rows[0]?.r;
  try {
    await db.exec(
      "insert into public.productos(legacy_id,nombre,categoria,marca,descripcion,unidad,tipo,activo,costo,precio_minorista) values ('NCP-1','Filtro prueba','Prueba','Prueba','','UND','almacenable',true,6,11.80)",
    );
    await usar("admin");
    await comprar(db, uuid(0x9303), [
      { producto: "NCP-1", almacen: "principal", cantidad: "5", costo: "6" },
    ]);
    await db.query("select public.crear_venta_mostrador($1,null,$2::jsonb)", [
      venta,
      JSON.stringify([
        {
          producto: "NCP-1",
          almacen: "principal",
          cantidad: "3",
          precio: "11.80",
        },
      ]),
    ]);
    await superusuario();
    const admin = (await uno<string>(
      "select id::text r from public.perfiles where rol='admin' limit 1",
    ))!;
    await db.exec(
      "insert into public.series_cpe_erp(ambiente,serie,siguiente) values ('pruebas','F001',2)",
    );
    await db.query(
      "update public.ventas_taller set documento='20000000002',cliente='Cliente Ficticio SAC' where id=$1",
      [venta],
    );
    await db.query(
      `insert into public.cpe_ventas_erp(venta_id,ambiente,tipo,serie,numero,estado,receptor,documento,direccion,fecha_emision,creado_por)
       values ($1,'pruebas','factura','F001',1,'aceptado','Cliente Ficticio SAC','20000000002','Calle Ficticia 1',
       (now() at time zone 'America/Lima')::date,$2)`,
      [venta, admin],
    );
    await db.exec(
      "update privado.control_devoluciones_parciales_erp set habilitado=true,motivo='Solo fixture PGlite',actualizado=now()",
    );
    const linea = (await uno<string>(
      "select id::text r from public.ventas_taller_items where venta_id=$1",
      [venta],
    ))!;

    await usar("caja");
    const propuesta = await uno<{
      total: number;
      requiere_revision_fiscal: boolean;
    }>(
      "select public.guardar_solicitud_devolucion_parcial_erp($1,$2,'Devolución de un filtro',$3::jsonb) r",
      [
        solicitud,
        venta,
        JSON.stringify([
          { linea_id: linea, cantidad: 1000, devolver_stock: true },
        ]),
      ],
    );
    assert.equal(propuesta?.requiere_revision_fiscal, true);
    assert.equal(Number(propuesta?.total), 1180);

    await usar("admin");
    const confirmar = () =>
      db.query("select public.confirmar_devolucion_parcial_erp($1,$2,true)", [
        solicitud,
        venta,
      ]);
    await assert.rejects(confirmar(), /nota de crédito parcial aceptada/);
    const preparar = (
      serie = "FC01",
      ambiente = "pruebas",
      motivo = "Devolución de un filtro",
    ) =>
      uno<string>(
        "select public.preparar_nota_credito_parcial($1,$2,$3,1,$4) r",
        [solicitud, ambiente, serie, motivo],
      );
    await assert.rejects(preparar("BC01"), /misma letra/);
    await assert.rejects(preparar("FC01", "produccion"), /otro ambiente/);
    await usar("caja");
    await assert.rejects(preparar(), /Acceso denegado/);
    await usar("admin");
    const nota = (await preparar())!;
    assert.equal(await preparar(), nota, "idempotente");
    await assert.rejects(
      preparar("FC01", "pruebas", "Otro motivo distinto"),
      /ya tiene una nota/,
    );
    // Con NC parcial vigente no hay NC total ni baja.
    await assert.rejects(
      db.query(
        "select public.preparar_nota_credito($1,'pruebas','FC01',1,'01','Anulación de la operación')",
        [venta],
      ),
      /notas de crédito parciales/,
    );
    await assert.rejects(
      db.query(
        "select public.preparar_baja_cpe($1,'pruebas','Error de prueba')",
        [venta],
      ),
      /notas de crédito parciales/,
    );

    // El servidor arma el documento con los datos de la base y el cálculo conciliado.
    const datos = await uno<{
      nota: {
        id: string;
        tipo: "nota_credito";
        serie: string;
        numero: number;
        fecha_emision: string;
        motivo: string;
      };
      afectado: {
        id: string;
        tipo: "factura";
        serie: string;
        numero: number;
        fecha_emision: string;
      };
      ajuste: unknown;
      ids: string[];
      acumulados: unknown;
    }>("select public.datos_nota_credito_parcial_erp($1) r", [nota]);
    const documento = datosDocumentoVenta.parse(
      await uno("select public.documento_venta_erp($1) r", [venta]),
    );
    const payload = prepararPayloadNcParcial(
      datos!.nota,
      datos!.afectado,
      datos!.nota.motivo,
      ventaParaDocumento(documento, "factura"),
      datos!.ids,
      datos!.ajuste,
      datos!.acumulados,
    );
    assert.equal(payload.total, "11.80");
    assert.equal(payload.tipo_de_nota_de_credito, 7);
    assert.equal(payload.documento_que_se_modifica_serie, "F001");
    assert.equal(datos!.nota.serie, "FC01");

    assert.equal(
      await uno<boolean>(
        "select public.iniciar_envio_nota_credito_parcial($1) r",
        [nota],
      ),
      true,
    );
    const responder = (estado: string, codigo: string | null) =>
      uno<boolean>(
        "select public.registrar_respuesta_nota_credito_parcial($1,$2,$3,'Respuesta ficticia',null,null,null,null,'simulado') r",
        [nota, estado, codigo],
      );
    await assert.rejects(responder("aceptado", "0"), /permission denied/);
    await db.exec("reset role; set role service_role");
    assert.equal(await responder("aceptado", "0"), true);

    await usar("admin");
    const listado = await uno<
      { motivo_bloqueo: string | null; nota_parcial: { estado: string } }[]
    >("select public.solicitudes_devolucion_parcial_erp($1) r", [venta]);
    assert.equal(listado?.[0].motivo_bloqueo, null);
    assert.equal(listado?.[0].nota_parcial.estado, "aceptado");
    await confirmar();
    await superusuario();
    assert.equal(
      Number(
        await uno<number>(
          "select cantidad r from public.saldos_stock_erp where producto_id='NCP-1' and almacen='principal'",
        ),
      ),
      3,
    );
  } finally {
    await db.close();
  }
});

test("NC parcial: cola de consulta automática exclusiva del servidor", async () => {
  const { db, usar, superusuario } = await baseKardex();
  try {
    for (const rol of ["admin", "caja", "vendedor", "mecanico"] as const) {
      await usar(rol);
      await assert.rejects(
        db.query(
          "select * from public.notas_parciales_pendientes_servicio('pruebas')",
        ),
        /permission denied/,
      );
      // Ningún usuario lee notas parciales salvo admin y caja.
      if (rol === "vendedor" || rol === "mecanico")
        assert.equal(
          (
            await db.query<{ n: number }>(
              "select count(*)::int n from public.notas_credito_parciales_erp",
            )
          ).rows[0].n,
          0,
        );
    }
    await superusuario();
    await db.exec("set role service_role");
    assert.equal(
      (
        await db.query(
          "select * from public.notas_parciales_pendientes_servicio('pruebas')",
        )
      ).rows.length,
      0,
    );
  } finally {
    await db.close();
  }
});

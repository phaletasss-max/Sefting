import assert from "node:assert/strict";
import { test } from "node:test";
import { prepararTaller } from "./taller-fixture.ts";
import {
  datosDocumentoVenta,
  ventaParaDocumento,
} from "../src/lib/sistema/documentos-venta/desde-venta.ts";
import {
  formaPagoImpresion,
  revisarVenta,
} from "../src/lib/sistema/documentos-venta/modelo.ts";
import { payloadEmision } from "../src/lib/sistema/cpe/pse.ts";

const denegada = { code: "42501" };
const invalida = { code: "22023" };

test("PT-09.4: la venta queda al contado o al crédito antes del comprobante, y la factura al crédito lleva su cuota", async () => {
  const { db, como, uno, filas, ingresar, enReparacion } =
    await prepararTaller();
  try {
    await como("admin");
    // Datos ficticios: el RUC cumple el dígito verificador pero no es de una empresa real.
    await db.query("select public.actualizar_empresa_erp($1)", [
      {
        nombre: "Taller de Prueba S.A.C.",
        nombre_comercial: "Taller Prueba",
        ruc: "20600000005",
        direccion: "Av. Ficticia 123",
        ciudad: "Arequipa",
        telefono: "054 000000",
        telefono_secundario: "",
        whatsapp: "51900000000",
        email: "contacto@ejemplo.pe",
        rubro: "Mecánica automotriz",
        eslogan: "Servicio de prueba",
        cuentas_bancarias: "",
      },
    ]);
    // El fixture aprueba la visita por S/ 300; la venta debe sumar ese subtotal.
    const nuevaVenta = async () => {
      const visita = await ingresar();
      await enReparacion(visita!);
      await como("vendedor");
      return uno<string>("select public.crear_venta_taller($1,$2)::text as r", [
        visita,
        JSON.stringify([
          {
            tipo: "servicio",
            descripcion: "Mantenimiento ficticio",
            cantidad: "1",
            precio: "300.00",
          },
        ]),
      ]);
    };
    const dia = (dias: number) =>
      uno<string>(
        "select ((now() at time zone 'America/Lima')::date + $1::integer)::text as r",
        [dias],
      );
    const definir = (venta: string, forma: string, vence: string | null) =>
      db.query("select public.definir_condicion_pago_venta($1,$2,$3)", [
        venta,
        forma,
        vence,
      ]);
    const cobrar = async (venta: string, importe: string) => {
      await como("caja");
      await db.query(
        "select public.registrar_cobro_taller(gen_random_uuid(),$1,$2,'efectivo',null)",
        [venta, importe],
      );
    };
    const reservar = (venta: string, tipo: "boleta" | "factura") =>
      uno<string>(
        "select public.preparar_cpe_venta($1,'pruebas',$2,$3,1,'Transportes Ficticios S.A.C.',$4,'Av. Ficticia 456')::text as r",
        [
          venta,
          tipo,
          tipo === "factura" ? "F001" : "B001",
          tipo === "factura" ? "20123456786" : "45678912",
        ],
      );

    // Por defecto la venta es al contado.
    const venta = (await nuevaVenta())!;
    const total = (await uno<string>(
      "select total::text as r from public.ventas_taller where id=$1",
      [venta],
    ))!;
    const centimos = Math.round(Number(total) * 100);
    assert.deepEqual(
      await filas(
        "select forma_pago, credito_vence from public.ventas_taller where id=$1",
        [venta],
      ),
      [{ forma_pago: "contado", credito_vence: null }],
    );

    // Solo administración fija el crédito, con una fecha de pago entre mañana y un año.
    const vence = (await dia(30))!;
    await como("vendedor");
    await assert.rejects(definir(venta, "credito", vence), denegada);
    await como("caja");
    await assert.rejects(definir(venta, "credito", vence), denegada);
    await como("admin");
    await assert.rejects(definir(venta, "credito", null), invalida);
    await assert.rejects(definir(venta, "credito", (await dia(0))!), invalida);
    await assert.rejects(
      definir(venta, "credito", (await dia(366))!),
      invalida,
    );
    await assert.rejects(definir(venta, "contado", vence), invalida);
    await assert.rejects(definir(venta, "canje", null), invalida);
    await definir(venta, "credito", vence);
    await definir(venta, "credito", vence); // repetir no cambia nada
    assert.deepEqual(
      await filas(
        "select forma_pago, credito_vence::text from public.ventas_taller where id=$1",
        [venta],
      ),
      [{ forma_pago: "credito", credito_vence: vence }],
    );
    assert.equal(
      await uno<number>(
        "select count(*)::integer as r from public.auditoria where tabla='ventas_taller' and registro_id=$1 and despues->>'forma_pago'='credito'",
        [venta],
      ),
      1,
    );

    // Al crédito: el cliente adelanta una parte, la boleta no procede y la factura sí, con saldo.
    await cobrar(venta, "54.00");
    await como("admin");
    await assert.rejects(reservar(venta, "boleta"), /emite factura/);
    const cpe = (await reservar(venta, "factura"))!;
    await assert.rejects(
      definir(venta, "contado", null),
      /comprobante reservado/,
    );

    const datos = datosDocumentoVenta.parse(
      await uno("select public.documento_venta_erp($1) as r", [venta]),
    );
    assert.equal(datos.venta.forma_pago, "credito");
    const factura = ventaParaDocumento(datos, "factura", {
      establecimiento: "0000",
    });
    assert.deepEqual(factura.pago.cuotas, [
      { fecha: vence, importe: centimos - 5400 },
    ]);
    assert.equal(factura.pago.adelanto, 5400);
    assert.deepEqual(revisarVenta("factura", factura), []);
    assert.equal(formaPagoImpresion("factura", factura.pago), "Crédito");
    assert.equal(
      formaPagoImpresion("nota", ventaParaDocumento(datos, "nota").pago),
      "Crédito",
    );
    const comprobante = (await uno<{
      serie: string;
      numero: number;
      fecha_emision: string;
    }>(
      "select jsonb_build_object('serie',serie,'numero',numero,'fecha_emision',fecha_emision) as r from public.cpe_ventas_erp where id=$1",
      [cpe],
    ))!;
    const payload = payloadEmision(
      { id: cpe, tipo: "factura", ...comprobante },
      factura,
    );
    const ddmmaaaa = vence.split("-").reverse().join("-");
    assert.equal(payload.condiciones_de_pago, "CRÉDITO");
    assert.equal(payload.fecha_de_vencimiento, ddmmaaaa);
    assert.deepEqual(payload.venta_al_credito, [
      {
        cuota: 1,
        fecha_de_pago: ddmmaaaa,
        importe: ((centimos - 5400) / 100).toFixed(2),
      },
    ]);
    assert.equal(payload.total, total);

    // Al contado: se reserva solo con la venta pagada; una venta pagada no pasa a crédito.
    const contado = (await nuevaVenta())!;
    await como("admin");
    await assert.rejects(reservar(contado, "boleta"), /pagada por completo/);
    await cobrar(contado, total);
    await como("admin");
    await assert.rejects(definir(contado, "credito", vence), /ya está pagada/);
    const boleta = (await reservar(contado, "boleta"))!;
    const datosContado = datosDocumentoVenta.parse(
      await uno("select public.documento_venta_erp($1) as r", [contado]),
    );
    const documentoBoleta = ventaParaDocumento(datosContado, "boleta");
    assert.equal(documentoBoleta.pago.forma, "contado");
    assert.deepEqual(documentoBoleta.pago.cuotas, []);
    const payloadBoleta = payloadEmision(
      {
        id: boleta,
        tipo: "boleta",
        serie: "B001",
        numero: 1,
        fecha_emision: (await dia(0))!,
      },
      documentoBoleta,
    );
    assert.equal("venta_al_credito" in payloadBoleta, false);
    assert.equal("condiciones_de_pago" in payloadBoleta, false);

    // Una venta anulada no cambia de condición.
    const anulada = (await nuevaVenta())!;
    await como("admin");
    await db.query("select public.anular_venta_mostrador($1,$2)", [
      anulada,
      "Corrección de prueba",
    ]);
    await assert.rejects(definir(anulada, "credito", vence), /anulada/);
  } finally {
    await db.close();
  }
});
